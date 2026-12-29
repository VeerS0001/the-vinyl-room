// Decides when a record gets changed. Skipping quickly only ever fetches the latest one.

/** The same pressing, whichever device reported it. */
export const recordKey = (view) => (view ? view.pressing || `${view.title}\n${view.artist}\n${view.album}` : "");

/** machine(): the radio, laptop or stereo, when that's what plays; null for the turntable.
    onDown(view): that record is on the platter now, and the needle may drop. */
export function createChanger({ room, stage, machine = () => null, canPerform = () => true, onDown = () => {}, sound = () => {} }) {
  let wanted = null, worn = "", busy = false;

  /** Without a hand to do it: the cover simply fades over. */
  async function fade(view) {
    const source = await room.pressing(view || {});
    if (recordKey(view) === recordKey(wanted)) { room.show(source); machine()?.show(view, source); }
    onDown(view);
  }

  async function perform() {
    await room.hold();
    if (worn) sound("needleUp");
    await stage().take(room.front, room.turn, () => room.setLifted(1));
    const view = wanted; // whatever is playing by now
    const source = await room.pressing(view || {});
    room.show(source);
    await stage().bring(source, () => { room.setLifted(0, 0); sound("recordDown"); });
    room.release();
    onDown(view);
    await stage().leave();
    return view;
  }

  /** Anything but the turntable changes songs in its own way. arrive() is when the new song shows. */
  async function performOn(gear) {
    let view = wanted;
    await gear.change(async () => {
      view = wanted;
      const source = await room.pressing(view || {});
      room.show(source);
      return { view, source };
    }, () => onDown(view));
    return view;
  }

  return async function change(view) {
    wanted = view;
    if (busy) return;
    busy = true;
    try {
      while (recordKey(wanted) !== worn) {
        let done = wanted;
        const gear = machine();
        if (wanted && stage() && canPerform()) done = await stage().alone(() => (gear ? performOn(gear) : perform()));
        else await fade(wanted);
        worn = recordKey(done);
      }
    } catch (error) {
      console.error(error);
      room.setLifted(0);
      room.release();
      onDown(wanted);
    } finally {
      busy = false;
    }
  };
}
