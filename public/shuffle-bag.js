/** Deals the names in a random order, then shuffles and starts again. */
export function shuffleBag(names, random = Math.random) {
  let bag = [], last = null;
  return () => {
    if (!bag.length) {
      bag = [...names];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag.length > 1 && bag.at(-1) === last) bag.reverse();
    }
    return (last = bag.pop());
  };
}
