import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MODE_LABEL } from '../trainingWeights';

import { apiFetch } from '../server';
import { sessionLabel, parseUtc } from '../dates';
import { cancelCardioStages } from '../reminders';
import CardioStageTimer from './CardioStageTimer';
import PlateLoad from './PlateLoad';

const isCardioEx = e => (e.exercise_type || e.ex_type || 'strength') === 'cardio';
// Lifts whose weight can go up next time (strength lifts from the workout itself)
const canRaise = e => !!e.entry_id && !e.temporary && !isCardioEx(e);

export default function ActiveRoutine({ session, routine, days, onComplete, onBack, api, savedProgress={} }) {
  const { routine_session_id, routine_name, day_sessions, training_type } = session;

  // Flatten all exercises with their day context
  const [allExercises, setAllExercises] = useState(() =>
    day_sessions.flatMap(ds =>
      ds.exercises.map(ex => ({ ...ex, day_name: ds.day_name, day_id: ds.day_id, session_id: ds.session_id }))
    )
  );
  // The clock runs from the routine's start, so locking the phone doesn't stop it
  // (older replies without started_at count time on screen, as before)
  const startMs = parseUtc(session.started_at)?.getTime() || null;
  const clockElapsed = () => Math.max(0, Math.floor((Date.now() - startMs) / 1000));
  const firstElapsed = startMs ? clockElapsed() : (savedProgress.elapsed_seconds || 0);
  const [elapsed,      setElapsed]      = useState(Math.min(firstElapsed, 7200));
  const [showComplete, setShowComplete] = useState(false);
  const [cardioTimers, setCardioTimers] = useState({}); // exerciseId -> { stageIdx, elapsed }
  const timerRef        = useRef(null);
  const saveRef         = useRef(null);
  const cardioTimerRefs = useRef({});
  const elapsedRef      = useRef(firstElapsed);
  const [keepGoing,  setKeepGoing]  = useState(false);
  const [completing, setCompleting] = useState(false);
  const endedRef = useRef(false);
  // Lifts to raise next time: { [entryId]: true }. Off until checked, and kept
  // with the routine's progress so leaving and resuming doesn't lose them.
  const [overloadMap, setOverloadMap] = useState(() => ({ ...(savedProgress.overloads || {}) }));
  const overloadRef = useRef(overloadMap);
  const setOverload = (entryId, on) => {
    const next = { ...overloadRef.current };
    if (on) next[String(entryId)] = true; else delete next[String(entryId)];
    overloadRef.current = next;
    setOverloadMap(next);
    saveProgress();
  };

  useEffect(() => {
    timerRef.current = setInterval(() => {
      elapsedRef.current = startMs ? clockElapsed() : elapsedRef.current + 1;
      if (elapsedRef.current >= 7200) {
        clearInterval(timerRef.current);
        clearInterval(saveRef.current);
        handleComplete('Auto-completed after 2 hours');
        return;
      }
      setElapsed(elapsedRef.current);
    }, 1000);
    // Save progress every 30 seconds, and when the phone locks or the app is left
    // (so a running cardio timer is kept)
    saveRef.current = setInterval(saveProgress, 30000);
    document.addEventListener('visibilitychange', saveProgress);
    return () => {
      clearInterval(timerRef.current); clearInterval(saveRef.current);
      document.removeEventListener('visibilitychange', saveProgress);
    };
  }, []);

  // Returns the save, so leaving the screen can wait for it before reloading
  function saveProgress() {
    const cardioTimers = {};
    Object.entries(cardioTimerRefs.current).forEach(([id, data]) => { if (data) cardioTimers[id] = data; });
    return apiFetch(`/api/routine-sessions/${routine_session_id}/progress`, {
      method:'PUT', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ elapsed_seconds: elapsedRef.current, cardio_timers: cardioTimers, overloads: overloadRef.current })
    }).catch(()=>{});
  }

  const allChecked = allExercises.length > 0 && allExercises.every(e => e.completed);
  useEffect(() => { if (allChecked && !keepGoing) setShowComplete(true); }, [allChecked]);

  const formatTime = secs => {
    const h=Math.floor(secs/3600), m=Math.floor((secs%3600)/60), s=secs%60;
    return h>0 ? `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}` : `${m}:${String(s).padStart(2,'0')}`;
  };

  const toggleExercise = async (ex) => {
    const newVal = !ex.completed;
    await api.put(`/session-exercises/${ex.id}/complete`, { completed: newVal });
    if (newVal) cancelCardioStages(ex.id);   // its cardio timer (if any) is done with
    setAllExercises(prev => prev.map(e => e.id===ex.id ? {...e, completed:newVal} : e));
  };

  const handleNoteChange = async (exId, note) => {
    await api.put(`/session-exercises/${exId}/note`, { note });
    setAllExercises(prev => prev.map(e => e.id===exId ? {...e, note} : e));
  };

  // Which lifts go up, per workout in the routine (the server only raises ticked ones)
  const dayOverloads = () => day_sessions.map(ds => {
    const entry_overloads = {};
    ds.exercises.filter(canRaise).forEach(e => {
      entry_overloads[String(e.entry_id)] = !!overloadRef.current[String(e.entry_id)];
    });
    return { session_id: ds.session_id, day_name: ds.day_name,
      apply_overload: Object.values(entry_overloads).some(Boolean), entry_overloads };
  });

  const handleComplete = async (autoNote='') => {
    if (endedRef.current) return;
    endedRef.current = true;
    setCompleting(true);
    try {
      await api.put(`/routine-sessions/${routine_session_id}/complete`, {
        duration_seconds: Math.min(elapsedRef.current, 7200),
        day_overloads: dayOverloads(),
        notes: autoNote,
      });
    } catch (e) {
      // Not saved (no signal?): stay on the routine so it can be tried again
      endedRef.current = false;
      setCompleting(false);
      window.alert(`Couldn't save the routine: ${e.message}`);
      return;
    }
    clearInterval(timerRef.current);
    clearInterval(saveRef.current);
    allExercises.forEach(e => cancelCardioStages(e.id));
    onComplete();
  };

  const completedCount = allExercises.filter(e => e.completed).length;
  const progress = allExercises.length > 0 ? (completedCount/allExercises.length)*100 : 0;

  // Group by day for headers
  const byDay = day_sessions.map(ds => ({
    ...ds,
    exercises: allExercises.filter(e => e.session_id === ds.session_id),
  }));

  return (
    <div>
      <div className="flex-between mb-16">
        <div className="flex-center gap-12">
          <button className="btn btn-ghost btn-sm" data-back onClick={() => {
            if (window.confirm('End routine without completing?')) onBack(saveProgress());
          }}>← Back</button>
          <div>
            <h1 className="section-title" style={{ marginBottom:0 }}>{routine_name}</h1>
            <div style={{ fontSize:12, color:'var(--text3)' }}>
              {sessionLabel(session)}
              {training_type && <span className={`training-badge ${training_type}`} style={{ marginLeft:8 }}>{MODE_LABEL[training_type]}</span>}
            </div>
          </div>
        </div>
        <div style={{ fontFamily:"'Barlow Condensed',sans-serif", fontSize:28, fontWeight:800, color:'var(--accent)', letterSpacing:2 }}>
          {formatTime(elapsed)}
        </div>
      </div>

      {/* Progress bar */}
      <div style={{ background:'var(--bg3)', borderRadius:99, height:6, marginBottom:8, overflow:'hidden' }}>
        <div style={{ background:'var(--accent)', height:'100%', width:`${progress}%`, transition:'width 0.3s', borderRadius:99 }} />
      </div>
      <div style={{ fontSize:12, color:'var(--text3)', marginBottom:20 }}>
        {completedCount} of {allExercises.length} exercises completed
      </div>

      {/* Exercises grouped by workout day */}
      <div style={{ marginBottom:24 }}>
        {byDay.map((ds, dIdx) => (
          <div key={ds.session_id} style={{ marginBottom:20 }}>
            {/* Day header */}
            <div style={{
              display:'flex', alignItems:'center', gap:10, marginBottom:8,
              padding:'6px 12px', background:'var(--bg2)', borderRadius:6,
              borderLeft:'3px solid var(--accent)',
            }}>
              <span style={{ fontFamily:"'Barlow Condensed',sans-serif", fontWeight:800,
                fontSize:14, textTransform:'uppercase', letterSpacing:1, color:'var(--accent)' }}>
                {ds.day_name}
              </span>
              <span style={{ fontSize:11, color:'var(--text3)' }}>
                {ds.exercises.filter(e=>e.completed).length}/{ds.exercises.length} done
              </span>
            </div>

            {/* Exercises for this day */}
            <div className="entry-list">
              {ds.exercises.map((ex, exIdx) => {
                const isCardio = ex.exercise_type==='cardio' || ex.ex_type==='cardio';
                const stages   = (() => {
                  const raw = ex.cardio_stages;
                  if (!raw) return [];
                  if (typeof raw === 'string') { try { return JSON.parse(raw); } catch(e) { return []; } }
                  return Array.isArray(raw) ? raw : [];
                })();
                const hasStages = isCardio && stages.length > 0;
                const setBreakdown = !isCardio && (ex.last_set_bump===1||ex.last_set_bump===true) ? (() => {
                  const sets = parseInt(ex.sets)||3, base=parseFloat(ex.weight)||0;
                  const bump = ex.last_set_bump_type==='percent' ? Math.round(base*(1+(ex.last_set_bump_value||10)/100)*4)/4 : base+(ex.last_set_bump_value||10);
                  return Array.from({length:sets},(_,i)=>({num:i+1,weight:i===sets-1?bump:base,isHeavy:i===sets-1}));
                })() : null;

                return (
                  <div key={ex.id} className="entry-row" style={{
                    borderColor: ex.completed ? 'var(--green)' : 'var(--border)',
                    background:  ex.completed ? '#34c75908' : 'var(--bg3)',
                    transition: 'all 0.2s',
                  }}>
                    <div className="flex-between" style={{ gap:10 }}>
                      <div style={{ flex:1 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                          <button onClick={() => toggleExercise(ex)} style={{
                            width:30, height:30, borderRadius:8, border:'2px solid', flexShrink:0,
                            borderColor: ex.completed ? 'var(--green)' : 'var(--border)',
                            background:  ex.completed ? 'var(--green)' : 'transparent',
                            cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
                            transition:'all 0.15s', fontSize:15, color:'#000', fontWeight:700,
                          }}>{ex.completed ? '✓' : ''}</button>
                          <div style={{ flex:1 }}>
                            <div className="entry-name" style={{ textDecoration:ex.completed?'line-through':'none', opacity:ex.completed?0.6:1 }}>
                              {ex.exercise_name}
                            </div>
                            <div className="entry-stats">
                              {isCardio ? (<>
                                {ex.distance>0 && <span className="entry-stat"><strong>{ex.distance}</strong> {ex.distance_unit}</span>}
                                {ex.duration_minutes>0 && <span className="entry-stat"><strong>{ex.duration_minutes}</strong> min</span>}
                                <span className="entry-stat" style={{ fontSize:11, color:'var(--text3)' }}>
                                  {ex.cardio_mode==='outdoor' ? '🏃 Outdoor' : '🏃 Machine'}
                                </span>
                              </>) : (<>
                                <span className="entry-stat"><strong>{ex.weight}</strong> lbs</span>
                                <span className="entry-stat"><strong>{ex.sets}</strong> × <strong>{ex.reps}</strong></span>
                              </>)}
                            </div>
                            {setBreakdown && (
                              <div style={{ display:'flex', gap:5, marginTop:5, flexWrap:'wrap' }}>
                                {setBreakdown.map(s => (
                                  <div key={s.num} style={{ padding:'2px 8px', borderRadius:5, fontSize:11, fontWeight:600,
                                    background:s.isHeavy?'#e8ff0018':'var(--bg4)', border:`1px solid ${s.isHeavy?'var(--accent)':'var(--border)'}`,
                                    color:s.isHeavy?'var(--accent)':'var(--text2)' }}>
                                    Set {s.num}: {s.weight}lbs{s.isHeavy?' 🔥':''}
                                  </div>
                                ))}
                              </div>
                            )}
                            {/* Plate lifts: what goes on each side (the heavy last set too) */}
                            {!isCardio && <PlateLoad weight={ex.weight} ex={ex} label={setBreakdown ? (setBreakdown.length > 2 ? `Sets 1–${setBreakdown.length - 1}:` : 'Set 1:') : null} />}
                            {!isCardio && setBreakdown && Number(ex.weight) > 0 && (
                              <PlateLoad weight={setBreakdown[setBreakdown.length - 1].weight} ex={ex} label={`🔥 Set ${setBreakdown.length}:`} />
                            )}
                            {hasStages && !ex.completed && (
                              <CardioStageTimer
                                key={ex.id}
                                timerId={ex.id}
                                name={ex.exercise_name}
                                stages={stages}
                                mode={ex.cardio_mode||'treadmill'}
                                savedState={savedProgress.cardio_timers?.[ex.id]}
                                onStateChange={state => { cardioTimerRefs.current[ex.id] = state; }}
                              />
                            )}
                            {hasStages && !!ex.completed && (
                              <div style={{ display:'flex', gap:4, flexWrap:'wrap', marginTop:6 }}>
                                {stages.map((s, i) => {
                                  const fmt = secs => `${Math.floor(secs/60)}:${String(secs%60).padStart(2,'0')}`;
                                  const label = ex.cardio_mode==='outdoor'
                                    ? `${fmt(s.duration_seconds||0)} — ${s.effort||'moderate'}`
                                    : `${fmt(s.duration_seconds||0)} — ${s.speed||0}mph${s.incline?` / ${s.incline}% incline`:''}`;
                                  return (
                                    <div key={i} style={{ padding:'3px 10px', borderRadius:6, fontSize:11,
                                      fontWeight:600, background:'#34c75930', border:'1px solid #34c75950',
                                      color:'var(--green)' }}>✓ {label}</div>
                                  );
                                })}
                              </div>
                            )}
                            <ExerciseNote
                              note={ex.note||''}
                              onChange={note => handleNoteChange(ex.id, note)}
                            />
                            {canRaise(ex) && (
                              <label style={{ display:'flex', alignItems:'center', gap:6, marginTop:6, cursor:'pointer' }}>
                                <input type="checkbox"
                                  checked={!!overloadMap[String(ex.entry_id)]}
                                  onChange={e => setOverload(ex.entry_id, e.target.checked)}
                                  style={{ accentColor:'var(--accent)', width:13, height:13 }} />
                                <span style={{ fontSize:11, color:'var(--text3)' }}>Apply overload next session</span>
                              </label>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display:'flex', justifyContent:'center', marginBottom:32 }}>
        <button className="btn btn-primary" style={{ padding:'12px 32px', fontSize:16 }}
          onClick={() => setShowComplete(true)}>✓ Complete Routine</button>
        {keepGoing && (
          <button className="btn btn-ghost btn-sm" onClick={() => {/* temp add for routines - future */}}>+ Add Exercise</button>
        )}
      </div>

      {showComplete && (
        <CompleteModal
          elapsed={elapsed}
          completedCount={completedCount}
          totalCount={allExercises.length}
          formatTime={formatTime}
          exercises={allExercises}
          overloadMap={overloadMap}
          onToggle={setOverload}
          completing={completing}
          onComplete={() => handleComplete()}
          onKeepGoing={() => { setShowComplete(false); setKeepGoing(true); }}
        />
      )}
    </div>
  );
}

function ExerciseNote({ note, onChange }) {
  const [editing, setEditing] = React.useState(false);
  const [val,     setVal]     = React.useState(note);
  React.useEffect(() => { setVal(note); }, [note]);
  const save = () => { setEditing(false); onChange(val); };

  if (editing) return (
    <div style={{ display:'flex', gap:6, marginTop:6, alignItems:'center' }}>
      <input autoFocus value={val} onChange={e=>setVal(e.target.value)}
        onKeyDown={e=>{ if(e.key==='Enter') save(); if(e.key==='Escape'){setVal(note);setEditing(false);} }}
        placeholder="Add a note..."
        style={{ flex:1, background:'var(--bg2)', border:'1px solid var(--accent)', borderRadius:6,
          padding:'4px 8px', fontSize:12, color:'var(--text)', outline:'none' }} />
      <button onClick={save} style={{ background:'var(--accent)', border:'none', borderRadius:6,
        padding:'4px 10px', fontSize:11, fontWeight:700, cursor:'pointer', color:'#000' }}>Save</button>
      <button onClick={()=>{setVal(note);setEditing(false);}}
        style={{ background:'none', border:'none', color:'var(--text3)', cursor:'pointer', fontSize:18 }}>✕</button>
    </div>
  );
  return (
    <div style={{ marginTop:5 }}>
      {val ? (
        <div style={{ display:'flex', gap:6, alignItems:'flex-start' }}>
          <span style={{ fontSize:11, color:'var(--text3)', fontStyle:'italic', flex:1 }}>📝 {val}</span>
          <button onClick={()=>setEditing(true)}
            style={{ background:'none', border:'none', color:'var(--text3)', cursor:'pointer', fontSize:10, padding:0 }}>edit</button>
        </div>
      ) : (
        <button onClick={()=>setEditing(true)}
          style={{ background:'none', border:'none', color:'var(--text3)', cursor:'pointer',
            fontSize:11, padding:0, textDecoration:'underline dotted' }}>+ add note</button>
      )}
    </div>
  );
}

// The end of the routine: pick which finished lifts go up next time
function CompleteModal({ elapsed, completedCount, totalCount, formatTime, exercises, overloadMap, onToggle, completing, onComplete, onKeepGoing }) {
  const lifts = exercises.filter(e => e.completed && canRaise(e));
  return (
    <div className="modal-backdrop">
      <div className="modal" style={{ maxWidth:480, textAlign:'center' }}>
        <div style={{ fontSize:48, marginBottom:8 }}>🎉</div>
        <div className="modal-title" style={{ justifyContent:'center' }}>Routine Complete!</div>
        <div style={{ fontSize:13, color:'var(--text2)', marginBottom:20 }}>
          Duration: <strong>{formatTime(elapsed)}</strong> · {completedCount}/{totalCount} exercises
        </div>
        {lifts.length > 0 && (
          <div style={{ background:'var(--bg3)', borderRadius:8, padding:14, marginBottom:20, textAlign:'left' }}>
            <div style={{ fontWeight:700, marginBottom:6, fontSize:14 }}>Apply progressive overload to:</div>
            {lifts.map((e, i) => (
              <label key={e.id} style={{ display:'flex', alignItems:'center', gap:10,
                padding:'7px 0', borderBottom:i<lifts.length-1?'1px solid var(--border)':'none', cursor:'pointer' }}>
                <input type="checkbox" checked={!!overloadMap[String(e.entry_id)]}
                  onChange={ev => onToggle(e.entry_id, ev.target.checked)}
                  style={{ width:16, height:16, accentColor:'var(--accent)', flexShrink:0 }} />
                <span style={{ flex:1, fontSize:13, fontFamily:"'Barlow Condensed',sans-serif", fontWeight:700,
                  textTransform:'uppercase', letterSpacing:0.5,
                  color: overloadMap[String(e.entry_id)] ? 'var(--green)' : 'var(--text)' }}>
                  {overloadMap[String(e.entry_id)] ? '↑ ' : ''}{e.exercise_name}
                </span>
                <span style={{ fontSize:11, color:'var(--text3)' }}>{e.weight} lbs</span>
              </label>
            ))}
          </div>
        )}
        <div style={{ display:'flex', gap:12, justifyContent:'center', flexWrap:'wrap' }}>
          <button className="btn btn-ghost" onClick={onKeepGoing} disabled={completing} style={{ fontSize:12 }}>
            I'm not done — keep going
          </button>
          <button className="btn btn-primary" onClick={onComplete} disabled={completing}>
            {completing ? 'Saving…' : 'Complete'}
          </button>
        </div>
      </div>
    </div>
  );
}
