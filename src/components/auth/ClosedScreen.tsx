import React from 'react';
import { usePos } from '../../context/PosContext';

export const ClosedScreen: React.FC = () => {
  const { closedScreen } = usePos();
  if (!closedScreen) return null;
  return (
    <div className="closed" id="closedScreen">
      <div>The POS has been closed. You can close this browser tab now.</div>
      <button type="button" id="restartBtn" onClick={() => window.location.reload()}>
        Open POS again
      </button>
    </div>
  );
};
