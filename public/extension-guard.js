(function () {
  if (typeof window === 'undefined' || window.__vcsExtensionGuardInstalled) return;
  window.__vcsExtensionGuardInstalled = true;

  function toText(val) {
    if (!val) return '';
    if (typeof val === 'string') return val;
    try {
      var parts = [];
      if (val.message) parts.push(String(val.message));
      if (val.name) parts.push(String(val.name));
      if (val.stack) parts.push(String(val.stack));
      if (val.filename) parts.push(String(val.filename));
      if (parts.length > 0) return parts.join(' ');
      return String(val);
    } catch (e) {
      return '';
    }
  }

  function isExtensionNoise(msg, src) {
    var combined = (String(msg || '') + ' ' + String(src || '')).toLowerCase();
    if (
      combined.indexOf('chrome-extension://') !== -1 ||
      combined.indexOf('moz-extension://') !== -1 ||
      combined.indexOf('safari-extension://') !== -1 ||
      combined.indexOf('nkbihfbeogaeaoehlefnkodbefgpgknn') !== -1 ||
      combined.indexOf('scripts/inpage.js') !== -1 ||
      combined.indexOf('failed to connect to metamask') !== -1
    ) {
      return true;
    }
    return false;
  }

  function isEventNoise(ev) {
    if (!ev) return false;
    if (ev.type === 'error') {
      return isExtensionNoise(
        ev.message || (ev.error && ev.error.message) || '',
        (ev.filename || '') + ' ' + toText(ev.error)
      );
    }
    if (ev.type === 'unhandledrejection') {
      var r = ev.reason;
      return isExtensionNoise(toText(r), r && r.stack ? String(r.stack) : '');
    }
    return false;
  }

  // 1. Register first-in-line capturing listeners on window
  var origAdd = window.addEventListener.bind(window);
  var origRemove = window.removeEventListener.bind(window);
  var listenerMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  origAdd(
    'error',
    function (ev) {
      if (isEventNoise(ev)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    true
  );

  origAdd(
    'unhandledrejection',
    function (ev) {
      if (isEventNoise(ev)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    true
  );

  // 2. Wrap subsequent error / unhandledrejection listeners so Next.js dev overlay
  // and parent frame telemetry never receive extension-injected exceptions
  window.addEventListener = function (type, listener, options) {
    if ((type === 'error' || type === 'unhandledrejection') && typeof listener === 'function') {
      var wrapped = listenerMap && listenerMap.get(listener);
      if (!wrapped) {
        wrapped = function (ev) {
          if (isEventNoise(ev)) {
            if (typeof ev.preventDefault === 'function') ev.preventDefault();
            return;
          }
          return listener.call(this, ev);
        };
        if (listenerMap) listenerMap.set(listener, wrapped);
      }
      return origAdd(type, wrapped, options);
    }
    return origAdd(type, listener, options);
  };

  window.removeEventListener = function (type, listener, options) {
    if ((type === 'error' || type === 'unhandledrejection') && listenerMap && listenerMap.has(listener)) {
      var wrapped = listenerMap.get(listener);
      return origRemove(type, wrapped, options);
    }
    return origRemove(type, listener, options);
  };

  // 3. Guard console.error against MetaMask / browser extension rejections
  if (typeof console !== 'undefined' && typeof console.error === 'function') {
    var origConsoleError = console.error.bind(console);
    console.error = function () {
      try {
        for (var i = 0; i < arguments.length; i++) {
          var arg = arguments[i];
          if (isExtensionNoise(toText(arg), arg && arg.stack ? String(arg.stack) : '')) {
            return;
          }
        }
      } catch (e) {}
      return origConsoleError.apply(console, arguments);
    };
  }
})();
