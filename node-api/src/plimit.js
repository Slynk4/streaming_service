/** p-limit style: returns run(fn) which executes at most `concurrency` fns at once. */
export function pLimit(concurrency) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= concurrency || queue.length === 0) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };
  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
}

/** Promise.all(items.map(fn)) with bounded concurrency; keeps order. */
export function mapLimit(items, concurrency, fn) {
  const limit = pLimit(Math.max(1, concurrency));
  return Promise.all(items.map((it, i) => limit(() => fn(it, i))));
}
