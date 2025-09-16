import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { WebsimSocket, useQuery } from '@websim/use-query';

const room = new WebsimSocket();

function App() {
  const [currentDayIndex, setCurrentDayIndex] = useState(0);
  const [prompt, setPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  // Get current day of year (0-365)
  const getDayOfYear = () => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const diff = now - start;
    return Math.floor(diff / (1000 * 60 * 60 * 24)) - 1;
  };

  useEffect(() => {
    setCurrentDayIndex(getDayOfYear());
    
    // Get current user
    window.websim.getCurrentUser().then(user => {
      setCurrentUser(user);
    });
  }, []);

  // Query leaderboard data
  const { data: leaderboardData, loading } = useQuery(
    room.query(`
      SELECT 
        u.id,
        u.username,
        l.day_${currentDayIndex}_data,
        l.day_${currentDayIndex}_status,
        l.day_${currentDayIndex}_timestamp,
        l.total_confirmed_frames
      FROM public.user_leaderboard l
      JOIN public.user u ON u.id = l.user_id
      WHERE l.day_${currentDayIndex}_data IS NOT NULL
      ORDER BY 
        CASE WHEN l.day_${currentDayIndex}_status = 'confirmed' THEN 0 ELSE 1 END,
        l.day_${currentDayIndex}_timestamp DESC
    `)
  );

  // Get consensus frame (top confirmed entry)
  const consensusFrame = leaderboardData?.find(item => 
    item[`day_${currentDayIndex}_status`] === 'confirmed'
  );

  const currentFrameData = consensusFrame?.[`day_${currentDayIndex}_data`];

  const handlePrevFrame = () => {
    setCurrentDayIndex(prev => Math.max(0, prev - 1));
  };

  const handleNextFrameNav = () => {
    setCurrentDayIndex(prev => Math.min(365, prev + 1));
  };

  const handleGenerateNextFrame = async () => {
    if (!prompt.trim() || !currentUser) return;

    setIsGenerating(true);
    
    try {
      // Generate image using AI
      const result = await websim.imageGen({
        prompt: currentFrameData ? 
          `Continue this animation frame with: ${prompt.trim()}. Make subtle changes that flow naturally from the previous frame.` :
          `Create the first frame of an animation: ${prompt.trim()}`,
        width: 400,
        height: 400,
        ...(currentFrameData && { image_inputs: [{ url: currentFrameData }] })
      });

      // Submit to leaderboard via comment
      await window.websim.postComment({
        content: `FRAME_SUBMISSION:DAY_${currentDayIndex}:${result.url}:${prompt.trim()}`
      });

      // Update user's leaderboard entry
      await room.collection('user_leaderboard').upsert({
        id: currentUser.id,
        user_id: currentUser.id,
        [`day_${currentDayIndex}_data`]: result.url,
        [`day_${currentDayIndex}_status`]: 'pending',
        [`day_${currentDayIndex}_timestamp`]: new Date().toISOString(),
        [`day_${currentDayIndex}_prompt`]: prompt.trim()
      });

      setPrompt('');
    } catch (error) {
      console.error('Error generating frame:', error);
    } finally {
      setIsGenerating(false);
    }
  };

  // Listen for new comments to process frame submissions
  useEffect(() => {
    const handleComment = async (data) => {
      const comment = data.comment;
      const content = comment.raw_content;
      
      if (content.startsWith('FRAME_SUBMISSION:')) {
        const [, dayPart, imageUrl, promptText] = content.split(':');
        const dayIndex = parseInt(dayPart.replace('DAY_', ''));
        
        // Process consensus logic here
        // For now, auto-confirm if it's the first submission of the day
        const existingEntries = leaderboardData?.filter(item => 
          item[`day_${dayIndex}_status`] === 'confirmed'
        ) || [];
        
        const status = existingEntries.length === 0 ? 'confirmed' : 'pending';
        
        await room.collection('user_leaderboard').upsert({
          id: comment.author.id,
          user_id: comment.author.id,
          [`day_${dayIndex}_data`]: imageUrl,
          [`day_${dayIndex}_status`]: status,
          [`day_${dayIndex}_timestamp`]: comment.created_at,
          [`day_${dayIndex}_prompt`]: promptText,
          total_confirmed_frames: status === 'confirmed' ? 
            (leaderboardData?.find(u => u.id === comment.author.id)?.total_confirmed_frames || 0) + 1 :
            (leaderboardData?.find(u => u.id === comment.author.id)?.total_confirmed_frames || 0)
        });
      }
    };

    window.websim.addEventListener('comment:created', handleComment);
    
    return () => {
      window.websim.removeEventListener('comment:created', handleComment);
    };
  }, [leaderboardData]);

  if (loading) {
    return <div className="loading">Loading consensus data...</div>;
  }

  return (
    <div className="app">
      <h1>Next Frame</h1>
      
      <div className="frame-container">
        {currentFrameData ? (
          <>
            <img 
              src={currentFrameData} 
              alt={`Frame for day ${currentDayIndex + 1}`}
              className="frame-image"
            />
            <div className={`consensus-badge ${consensusFrame ? 'confirmed' : 'pending'}`}>
              {consensusFrame ? 'Consensus' : 'Pending'}
            </div>
          </>
        ) : (
          <div className="frame-placeholder">
            No frame data for day {currentDayIndex + 1}
          </div>
        )}
      </div>

      <div className="controls">
        <div className="navigation">
          <button 
            className="button" 
            onClick={handlePrevFrame}
            disabled={currentDayIndex === 0}
          >
            ← Previous
          </button>
          
          <div className="frame-info">
            Day {currentDayIndex + 1} / 366
          </div>
          
          <button 
            className="button" 
            onClick={handleNextFrameNav}
            disabled={currentDayIndex === 365}
          >
            Next →
          </button>
        </div>

        <textarea
          className="prompt-input"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe the change or addition for the next frame..."
        />

        <button 
          className="button primary"
          onClick={handleGenerateNextFrame}
          disabled={isGenerating || !prompt.trim()}
        >
          {isGenerating ? 'Generating...' : 'Next Frame'}
        </button>
      </div>

      <div className="leaderboard">
        <div className="leaderboard-header">
          Daily Leaderboard - Day {currentDayIndex + 1}
        </div>
        {leaderboardData?.map((user, index) => (
          <div key={user.id} className="leaderboard-item">
            <img 
              src={`https://images.websim.com/avatar/${user.username}`}
              alt={user.username}
              className="user-avatar"
            />
            <div className="user-name">{user.username}</div>
            <div className="frame-count">
              {user.total_confirmed_frames || 0} frames
            </div>
            <div className={`status ${user[`day_${currentDayIndex}_status`]}`}>
              {user[`day_${currentDayIndex}_status`]}
            </div>
          </div>
        )) || <div className="loading">No submissions yet today</div>}
      </div>
    </div>
  );
}

const root = createRoot(document.getElementById('root'));
root.render(<App />);