import React from 'react';
import type { PosWindow } from '../../types/pos';
import { NameListWindow } from '../inventory/NameListWindow';

export const CitiesWindow: React.FC<{ win: PosWindow }> = ({ win }) => (
  <NameListWindow win={win} props={{ kind: 'city' }} />
);
