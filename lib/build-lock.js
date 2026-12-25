'use strict';

function createBuildLock() {
  let owner = null;
  return {
    acquire(id) {
      const key = String(id || '').trim();
      if (!key || owner !== null) return null;
      owner = key;
      let released = false;
      return function release() {
        if (released) return;
        released = true;
        if (owner === key) owner = null;
      };
    },
    isBusy() { return owner !== null; },
    activeId() { return owner; }
  };
}

module.exports = { createBuildLock };
