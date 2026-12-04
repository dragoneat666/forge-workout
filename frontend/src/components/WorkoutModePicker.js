import React, { useEffect, useState } from 'react';
import { DEFAULT_MODES, DEFAULT_SETTINGS, MODE_LABEL, MODE_ORDER } from '../trainingWeights';

// Asked when a workout or routine starts: Endurance or Strength. Each lift then uses
// that type's weight from My Stats and its sets × reps. The list underneath shows
// what every lift will be in each type (entries come with `plans` from the server).
export default function WorkoutModePicker({ title, entries=[], lastType='', api, onPick, onClose }) {
  const [settings, setSettings] = useState(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    api.get('/training-weights').then(setSettings)
      .catch(() => setSettings({ ...DEFAULT_SETTINGS, modes: DEFAULT_MODES }));
  }, []); // eslint-disable-line

  const modes = settings?.modes || DEFAULT_MODES;
  const pct = mode => (settings || DEFAULT_SETTINGS)[`${mode}_pct`];
  const lifts = entries.filter(e => e.plans);

  const pick = async mode => {
    if (starting) return;
    setStarting(true);
    try { await onPick(mode); } finally { setStarting(false); }
  };

  const planText = p => `${p.weight > 0 ? `${p.weight} lbs` : '—'} · ${p.sets}×${p.reps}`;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ maxWidth:560 }} onClick={e => e.stopPropagation()}>
        <div className="modal-title">How are you training today?</div>
        {title && <div style={{ fontSize:13, color:'var(--text3)', marginTop:-12, marginBottom:14 }}>{title}</div>}

        <div className="mode-choices">
          {MODE_ORDER.map(mode => (
            <button key={mode} className={`mode-choice ${mode}`} onClick={() => pick(mode)} disabled={starting}>
              {lastType === mode && <span className="mode-choice-last">Last time</span>}
              <div className="mode-choice-name">{MODE_LABEL[mode]}</div>
              <div className="mode-choice-detail">{pct(mode)}% of Max · {modes[mode].sets} sets × {modes[mode].reps} reps</div>
            </button>
          ))}
        </div>

        {lifts.length > 0 && (
          <div className="mode-preview">
            <div className="mode-preview-row head">
              <span>Exercise</span><span className="e">Endurance</span><span className="s">Strength</span>
            </div>
            {lifts.map(e => (
              <div key={e.id} className="mode-preview-row">
                <span className="mode-preview-name" title={e.exercise_name}>{e.exercise_name}</span>
                <span className="e">{planText(e.plans.endurance)}</span>
                <span className="s">{planText(e.plans.strength)}</span>
              </div>
            ))}
            <div style={{ fontSize:11, color:'var(--text3)', marginTop:8 }}>
              Weights come from My Stats. Sets × reps can be changed per exercise (Edit) or for everything in Settings.
            </div>
          </div>
        )}

        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose} disabled={starting}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
