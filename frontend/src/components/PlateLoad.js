// For lifts loaded with plates: a reminder of what goes on the machine at this
// weight — the bar (if it has one), then one box per side with that side's plates.
import React from 'react';
import { plateLoad } from '../plates';

const box = accent => ({
  display:'inline-flex', alignItems:'center', justifyContent:'center', minWidth:32,
  padding:'2px 6px', borderRadius:6, fontSize:12, fontWeight:700,
  background: accent ? '#e8ff0012' : 'var(--bg4)',
  border: `1px solid ${accent ? 'var(--accent)' : 'var(--border)'}`,
  color: accent ? 'var(--accent)' : 'var(--text2)',
});

export default function PlateLoad({ weight, ex, label }) {
  const load = plateLoad(weight, ex);
  if (!load || !(Number(weight) > 0)) return null;
  const barOnly = load.bar > 0 && load.perSide === 0;
  return (
    <div className="plate-load" style={{ display:'flex', alignItems:'center', gap:4, flexWrap:'wrap',
      marginTop:6, fontSize:11, color:'var(--text3)' }}>
      {label && <span>{label}</span>}
      {load.bar > 0 && <span style={box(false)}>Bar {load.bar}</span>}
      {load.belowBar ? <span>less than the bar</span>
        : barOnly ? <span>bar only</span>
        : (<>
          {Array.from({ length: load.sides }, (_, i) => <span key={i} style={box(true)}>{load.perSide}</span>)}
          <span>{load.sides === 2 ? 'each side' : 'one side'}</span>
        </>)}
    </div>
  );
}
