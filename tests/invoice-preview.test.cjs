const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

const record = {
  reviewId: 'review-one', id: 'JOB-1', type: 'House', status: 'completed',
  date: '2026-11-11', displayDate: '11 Nov 2026', projectAddress: 'Work site',
  scheduledHours: 2, workedHours: 2, approvedHours: 1.5, hourlyRate: 30,
  workerId: 'worker-one', workerName: 'Sam', clientId: '', clientName: '', clientAddress: '', icon: 'house',
};
const profile = { id: 'worker-one', name: 'Sam', address: 'Worker address',
  phone: '0400000000', email: 'sam@example.test', abn: '12345678901',
  bsb: '001234', accountNumber: '000123456', accountName: 'Hidden account holder' };
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness({ records = [record], response = Promise.resolve({ data: { success: true, data: profile }, error: null }) } = {}) {
  const slots = [], alerts = [], outputs = [];
  let index = 0, focus;
  const { load } = createLoader({
    react: {
      useState: initial => {
        const key = index++;
        if (!(key in slots)) slots[key] = typeof initial === 'function' ? initial() : initial;
        return [slots[key], value => { slots[key] = typeof value === 'function' ? value(slots[key]) : value; }];
      },
      useRef: initial => {
        const key = index++;
        if (!(key in slots)) slots[key] = { current: initial };
        return slots[key];
      },
      useCallback: callback => callback,
      useMemo: callback => callback(),
    },
    'expo-router': { useRouter: () => ({ push() {} }), useFocusEffect: callback => { focus = callback; } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', Alert: { alert: (...args) => alerts.push(args) } },
    '../src/components/ZevversChrome': { Card: 'Card', EmptyState: 'EmptyState', ZevversScreen: 'Screen' },
    '../src/styles/InvoicePreviewScreen.styles': { styles: {} },
    '../src/styles/zavverTheme': { colors: {} },
    '../src/utils/invoiceStorage': { loadInvoiceRecords: async () => records },
    '../lib/supabase': { supabase: { rpc: async () => response } },
    '../utils/currentUser': { getMobileSessionToken: async () => 'fixture-token', clearCurrentSession: async () => {} },
    '../src/services/invoiceOutputService': {
      outputInvoice: async (html, mode) => { outputs.push({ html, mode }); }, isInvoiceOutputCancelled: () => false,
    },
  });
  const Screen = load('app/invoice.tsx').default;
  return { alerts, outputs, focus: () => focus(), render: () => { index = 0; return Screen(); } };
}
function nodes(node, output = []) {
  if (Array.isArray(node)) node.forEach(item => nodes(item, output));
  else if (node && typeof node === 'object') { output.push(node); nodes(node.props?.children, output); }
  return output;
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join('');
  if (node && typeof node === 'object') return text(node.props?.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
function referenceIn(tree) {
  return text(nodes(tree).find(node => node.type === 'Text' && text(node).startsWith('Reference: '))).slice('Reference: '.length);
}

test('preview and PDF share a stable reference; reopening generates a fresh one and keeps the simplified layout', async () => {
  const h = harness();
  h.render();
  const close = h.focus();
  await tick();
  const tree = h.render(), content = text(tree);
  const reference = referenceIn(tree);
  assert.match(reference, /^ZAV-REF-\d{8}-[A-Z0-9]+$/);
  assert.ok(text(h.render()).includes(reference));
  assert.doesNotMatch(content, /Invoice number|Approved hours|Admin approved|Account name|Hidden account holder/i);
  assert.match(content, /Billable hours: 1\.50 h/);
  for (const value of ['Zavvers', '14A Newbury Street Balga', 'WA 6061', 'connect@zavvers.com.au', '1800 957 229']) assert.ok(content.includes(value));
  const print = nodes(tree).find(node => node.type === 'Pressable' && text(node).includes('PRINT / SAVE PDF'));
  print.props.onPress();
  h.alerts.at(-1)[2].find(action => action.text === 'Save / Share PDF').onPress();
  await tick();
  assert.equal(h.outputs.length, 1);
  assert.equal(h.outputs[0].mode, 'pdf');
  assert.ok(h.outputs[0].html.includes(`Reference: ${reference}`));
  close();
  const closeNext = h.focus();
  assert.equal(nodes(h.render()).find(node => node.type === 'EmptyState').props.title, 'Loading invoice');
  await tick();
  const next = referenceIn(h.render());
  assert.notEqual(next, reference);
  closeNext();
});

test('loading, failed profiles and foreign work records cannot expose invoice output', async () => {
  let reject;
  const pending = new Promise((resolve, fail) => { reject = fail; });
  const h = harness({ response: pending });
  h.render();
  const close = h.focus();
  await tick();
  assert.equal(h.render().props.right, undefined);
  reject(Error('Profile unavailable'));
  await tick();
  assert.equal(nodes(h.render()).find(node => node.type === 'EmptyState').props.subtitle, 'Profile unavailable');
  assert.equal(h.render().props.right, undefined);
  assert.deepEqual(h.outputs, []);
  close();
  const foreign = harness({ records: [{ ...record, workerId: 'other-worker' }] });
  foreign.render();
  const closeForeign = foreign.focus();
  await tick();
  assert.match(nodes(foreign.render()).find(node => node.type === 'EmptyState').props.subtitle, /another worker/);
  assert.equal(foreign.render().props.right, undefined);
  closeForeign();
});
