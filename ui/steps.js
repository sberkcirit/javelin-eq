// Undo and redo. Each step is a text with everything it covers; what one drag or one key press
// changes is one step, however many times it was saved on the way.
export class Steps {
  past = []; next = []; now = null; gesture = null;
  record(value, gesture) {
    if (value === this.now) return;
    if (this.now !== null && gesture !== this.gesture) { this.past.push(this.now); if (this.past.length > 200) this.past.shift(); }
    this.next = []; this.now = value; this.gesture = gesture;
    if (this.past.at(-1) === value) { this.past.pop(); this.gesture = null; } // dragged back to where it was
  }
  // What to go to, or null when there is nothing left. By -1 back, by 1 forward.
  step(by) {
    const [from, to] = by < 0 ? [this.past, this.next] : [this.next, this.past];
    if (!from.length) return null;
    to.push(this.now); this.gesture = null;
    return (this.now = from.pop());
  }
}
// Locks are not steps: a locked profile stays as it is, whatever is undone.
export const unlocked = (profiles) => profiles.map(({ lock, ...p }) => p);
export function restored(profiles, current) {
  const locked = current.filter((p) => p.lock), same = (p) => locked.find((l) => l.id === p.id);
  return [...profiles.map((p) => same(p) ?? p), ...locked.filter((l) => !profiles.some((p) => p.id === l.id))];
}
