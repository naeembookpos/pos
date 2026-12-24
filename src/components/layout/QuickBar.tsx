import React from 'react';
import { MENU_ICONS, QUICK_BTNS } from '../../constants/menus';
import { menuAllowed } from '../../constants/permissions';
import { usePos } from '../../context/PosContext';
import { usePosActions } from '../../hooks/usePosActions';

export const QuickBar: React.FC = () => {
  const { curUser, toast } = usePos();
  const { dispatchAction } = usePosActions();

  const handleClick = (sc: string) => {
    const map: Record<string, { path: string[]; action: string; arg: boolean }> = {
      F2: { path: ['Retail Sale', 'Sale Bill/Cash Memo'], action: 'openRetailBill', arg: false },
      F4: { path: ['Trade Sale', 'New Trade Invoice'], action: 'openTradeBill', arg: false },
      F8: { path: ['Purchases', 'Purchase Bill'], action: 'openPurchase', arg: false },
    };
    const m = map[sc];
    if (!m) return;
    if (!menuAllowed(curUser, m.path)) {
      toast('You do not have the right to open this screen.', true);
      return;
    }
    dispatchAction(m.action, m.arg);
  };

  return (
    <div className="qbar" id="qbar" role="toolbar" aria-label="Quick buttons">
      {QUICK_BTNS.map((q) => (
        <button
          key={q.sc}
          type="button"
          className={'qb-btn ' + q.cls}
          title={q.tip}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleClick(q.sc)}
        >
          <span
            className="qb-ic"
            dangerouslySetInnerHTML={{
              __html:
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                (MENU_ICONS[q.icon] || '') +
                '</svg>',
            }}
          />
          <span>{q.label}</span>
          <kbd>{q.sc}</kbd>
        </button>
      ))}
    </div>
  );
};
