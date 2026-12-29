// Decides when a record gets changed. Skipping quickly only ever fetches the latest one.

/** The same pressing, whichever device reported it. */
export const recordKey = (view) => (view ? `${view.title}\n${view.artist}\n${view.album}` : "");

export function createChanger({ room, stage, canPerform = () => true }) {
  let wanted = null, worn = "", busy = false;

  /** Without a hand to do it: the cover simply fades over. */
  async function fade(view) {
    const source = await room.pressing(view || {});
    if (recordKey(view) === recordKey(wanted)) room.show(source);
  }

  async function perform() {
    await room.hold();
    await stage().take(room.front, room.turn, () => room.setLifted(1));
    const view = wanted; // whatever is playing by now
    const source = await room.pressing(view || {});
    room.show(source);
    await stage().bring(source, () => room.setLifted(0, 0));
    room.release();
    await stage().leave();
    return view;
  }

  return async function change(view) {
    wanted = view;
    if (busy) return;
    busy = true;
    try {
      while (recordKey(wanted) !== worn) {
        let done = wanted;
        if (wanted && stage() && canPerform()) done = await perform();
        else await fade(wanted);
        worn = recordKey(done);
      }
    } catch (error) {
      console.error(error);
      room.setLifted(0);
      room.release();
    } finally {
      busy = false;
    }
  };
}
