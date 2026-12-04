const PREFIX = 'balance-point:';

export function openStorage(onUnavailable) {
  const memory = new Map();
  let storage;
  try {
    storage = window.localStorage;
    storage.setItem(PREFIX + 'probe', '1');
    storage.removeItem(PREFIX + 'probe');
  } catch {
    storage = undefined;
    onUnavailable();
  }

  function read(key) {
    try {
      const stored = storage?.getItem(PREFIX + key);
      return stored === undefined ? memory.get(key) : JSON.parse(stored);
    } catch {
      return memory.get(key);
    }
  }

  function write(key, value) {
    memory.set(key, value);
    try {
      storage?.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      storage = undefined;
      onUnavailable();
    }
  }

  function dates() {
    const keys = new Set(memory.keys());
    try {
      for (let i = 0; i < (storage?.length ?? 0); i++) {
        const key = storage.key(i);
        if (key?.startsWith(PREFIX)) keys.add(key.slice(PREFIX.length));
      }
    } catch {
      onUnavailable();
    }
    return [...keys].filter(key => /^\d{4}-\d{2}-\d{2}$/.test(key) &&
      Number.isFinite(Date.parse(key)));
  }

  return { read, write, dates, keyFor: key => PREFIX + key };
}
