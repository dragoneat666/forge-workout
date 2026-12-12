// Machine types for exercises. Free weights loaded with plates ('plates') log the
// total weight; the workout screen shows what goes on each side as a reminder.
export const MACHINE_TYPES = [
  { value: '',           label: 'Not set' },
  { value: 'stack',      label: 'Weight stack machine' },
  { value: 'cable',      label: 'Cable machine' },
  { value: 'plates',     label: 'Free weight machine (plates)' },
  { value: 'dumbbells',  label: 'Dumbbells' },
  { value: 'bodyweight', label: 'Body weight' },
];
export const machineLabel = type => MACHINE_TYPES.find(t => t.value === type)?.label || '';
export const DEFAULT_BAR = 45;

const round = n => Math.round(n * 100) / 100;

// What to load for a plate lift at this total weight, or null for other lifts:
// { bar, sides, perSide, belowBar } — perSide is the plates on each side (or on
// the one side), after taking off the bar.
export function plateLoad(weight, ex) {
  if (!ex || ex.machine_type !== 'plates') return null;
  const total = Number(weight) || 0;
  const bar = Number(ex.bar_weight) > 0 ? Number(ex.bar_weight) : 0;
  const sides = Number(ex.plate_sides) === 1 ? 1 : 2;
  return { bar, sides, perSide: round(Math.max(0, total - bar) / sides), belowBar: bar > 0 && total < bar };
}
