const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');

module.exports = function createLoader(mocks = {}) {
  const cache = new Map();
  const logs = [];
  const load = (file) => {
    const filename = path.resolve(root, file);
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    const requireLocal = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.startsWith('.')) {
        const alias = Object.keys(mocks).find(key => key.startsWith('.') && path.basename(key) === path.basename(name));
        if (alias) return mocks[alias];
        return load(path.resolve(path.dirname(filename), name) + '.ts');
      }
      return require(name);
    };
    const logger = Object.fromEntries(['log','info','warn','error'].map(level => [level, (...args) => logs.push({ level, args })]));
    vm.runInThisContext('(function(require,module,exports,console){' + code + '\n})', {filename})(requireLocal,module,module.exports,logger);
    return module.exports;
  };
  return { load, logs };
};
