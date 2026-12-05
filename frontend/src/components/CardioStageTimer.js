// Cardio timer with stages (treadmill speed + incline, or outdoor effort),
// shared by the workout and routine screens.
//
// It runs on the real clock: it remembers when it was started, so locking the
// phone (which pauses the page) doesn't slow it, and it is right again the
// moment the screen comes back. In the Android app every stage change and the
// end are also notifications that buzz, so the phone says when to change speed
// even with the screen off. The website chimes instead.
import React, { useState, useEffect, useRef } from 'react';
import { isNative } from '../server';
import { scheduleCardioStages, cancelCardioStages } from '../reminders';

const EFFORT_LABELS = { easy:'Easy', moderate:'Moderate', hard:'Hard', sprint:'Sprint' };
const fmt = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function stageText(s, mode) {
  return mode === 'outdoor'
    ? (EFFORT_LABELS[s.effort] || s.effort || 'Moderate')
    : `${s.speed || 0} mph${s.incline ? `, ${s.incline}% incline` : ''}`;
}

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.4);
  } catch (e) {}
  try { navigator.vibrate?.([300, 150, 300]); } catch (e) {}
}

// The timer's state: base = seconds done before the current run, since = when
// the current run started (ms), or null while paused. Saved as
// { base, running_since }; older saves were { stage_index, stage_elapsed }.
function restore(saved, stages, total) {
  if (!saved) return { base: 0, since: null };
  if (saved.base != null || saved.running_since != null) {
    return { base: Math.min(total, Number(saved.base) || 0), since: saved.running_since || null };
  }
  let base = 0;
  for (let i = 0; i < (saved.stage_index || 0); i++) base += stages[i]?.duration_seconds || 0;
  base += saved.stage_elapsed || 0;
  return { base: Math.min(base, Math.max(0, total - 1)), since: null };
}

// timerId: the session exercise's id (keeps its notifications apart);
// name: shown in the notifications, e.g. "Walking".
export default function CardioStageTimer({ timerId, name = 'Cardio', stages, mode, savedState = null, onStateChange = null }) {
  const total = stages.reduce((s, st) => s + (st.duration_seconds || 0), 0);
  const [run, setRun] = useState(() => restore(savedState, stages, total));
  const [, setTick] = useState(0);
  const elapsedOf = r => Math.min(total, Math.max(0, Math.floor(r.base + (r.since ? (Date.now() - r.since) / 1000 : 0))));
  const elapsed = elapsedOf(run);
  const running = !!run.since;
  const done = elapsed >= total;

  // Where we are: the current stage and the seconds left in it
  let stageIdx = stages.length - 1, stageLeft = 0;
  for (let i = 0, start = 0; i < stages.length; i++) {
    const dur = stages[i].duration_seconds || 0;
    if (elapsed < start + dur) { stageIdx = i; stageLeft = start + dur - elapsed; break; }
    start += dur;
  }

  // Redraw every second while running, and straight away when the screen comes back
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setTick(x => x + 1), 1000);
    const onVisible = () => { if (!document.hidden) setTick(x => x + 1); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [running]);

  // Finished: stop there
  useEffect(() => {
    if (running && done) setRun({ base: total, since: null });
  }, [running, done, total]);

  // A new stage while watching the screen: chime (the app's notification buzzes instead)
  const lastStage = useRef(stageIdx);
  useEffect(() => {
    if (lastStage.current !== stageIdx && running && !isNative && !document.hidden) chime();
    lastStage.current = stageIdx;
  }, [stageIdx]); // eslint-disable-line
  const wasDone = useRef(done);
  useEffect(() => {
    if (done && !wasDone.current && !isNative && !document.hidden) chime();
    wasDone.current = done;
  }, [done]);

  // Save the state with the workout, and line up (or drop) the phone's notifications
  useEffect(() => {
    onStateChange?.({ base: run.base, running_since: run.since });
    // Paused or reset: drop them. Finished on its own: leave the "done" one to buzz.
    if (!run.since) { if (run.base < total) cancelCardioStages(timerId); return; }
    const items = [];
    let start = 0;
    stages.forEach((s, i) => {
      if (i > 0 && start > run.base) {
        items.push({ k: i, at: run.since + (start - run.base) * 1000,
          title: `${name}: stage ${i + 1} of ${stages.length}`, body: `Now ${stageText(s, mode)}` });
      }
      start += s.duration_seconds || 0;
    });
    items.push({ k: 0, at: run.since + (total - run.base) * 1000, title: `${name} done`, body: `${fmt(total)} finished.` });
    scheduleCardioStages({ timerId, items });
  }, [run]); // eslint-disable-line

  const toggle = () => setRun(r => (r.since ? { base: elapsedOf(r), since: null } : { base: r.base, since: Date.now() }));
  const reset = () => setRun({ base: 0, since: null });

  return (
    <div style={{ marginTop:8, background:'var(--bg2)', borderRadius:8, padding:10 }}>
      <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8, flexWrap:'wrap' }}>
        <button onClick={done ? undefined : toggle}
          style={{ padding:'4px 12px', borderRadius:6, border:'1px solid var(--accent)',
            background: running ? 'var(--accent)' : 'transparent',
            color: running ? '#000' : 'var(--accent)', cursor: done ? 'default' : 'pointer', fontSize:11, fontWeight:700 }}>
          {done ? '✓ Done' : running ? '⏸ Pause' : elapsed === 0 ? '▶ Start' : '▶ Resume'}
        </button>
        {!done && <span style={{ fontSize:11, color:'var(--text3)' }}>Total: {fmt(total - elapsed)} left</span>}
        {elapsed > 0 && !done && (
          <span style={{ fontSize:11, color:'var(--accent)', fontWeight:700 }}>Stage: {fmt(stageLeft)}</span>
        )}
        {elapsed > 0 && (
          <button onClick={reset}
            style={{ background:'none', border:'none', color:'var(--text3)', cursor:'pointer', fontSize:11 }}>Reset</button>
        )}
      </div>
      <div style={{ display:'flex', gap:4, flexWrap:'wrap' }}>
        {stages.map((s, i) => {
          const end = stages.slice(0, i + 1).reduce((sum, st) => sum + (st.duration_seconds || 0), 0);
          const isCurrent = i === stageIdx && elapsed > 0 && !done;
          const isPast = elapsed >= end && !isCurrent;
          return (
            <div key={i} style={{
              padding:'4px 10px', borderRadius:6, fontSize:11, fontWeight:600, transition:'all 0.2s',
              background: isCurrent ? 'var(--accent)' : isPast ? '#34c75930' : 'var(--bg4)',
              border: `1px solid ${isCurrent ? 'var(--accent)' : isPast ? '#34c75950' : 'var(--border)'}`,
              color: isCurrent ? '#000' : isPast ? 'var(--green)' : 'var(--text2)',
            }}>
              {fmt(s.duration_seconds || 0)} — {stageText(s, mode).replace(', ', ' / ')}
            </div>
          );
        })}
      </div>
    </div>
  );
}
