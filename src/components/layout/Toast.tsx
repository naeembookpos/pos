import React from 'react';
import { usePos } from '../../context/PosContext';

export const Toast: React.FC = () => {
  const { toastState } = usePos();
  return (
    <div
      className={'toast' + (toastState.show ? ' show' : '') + (toastState.err ? ' err' : '')}
      id="toast"
      role="status"
      aria-live="polite"
    >
      {toastState.msg}
    </div>
  );
};
