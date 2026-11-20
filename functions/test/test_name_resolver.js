/**
 * test_name_resolver.js
 *
 * 單元測試：LINE 名稱優先對應資料庫人名與座談會名稱正規化邏輯
 */

const assert = require('assert');
const {
  normalizeToDbMemberName,
  resolveLineSpeakerName,
  normalizeSeminarNameField
} = require('../nameResolver');

console.log('🧪 開始執行 LINE 姓名與資料庫人名解析單元測試...\n');

let passedTests = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}:`, err.message);
    throw err;
  }
}

const mockMembers = [
  { id: 'm_01', name: '蔡松恩', leader: '松恩' },
  { id: 'm_02', name: '官泰佑', leader: '泰佑' },
  { id: 'm_03', name: '蕭惠婷', leader: '惠婷' },
  { id: 'm_04', name: '王小明', leader: '泰佑', lineUserId: 'U_MEMBER_XIAOMING' },
  { id: 'm_05', name: '吳思潔', leader: '惠婷' },
  { id: 'm_06', name: '張詠喆', leader: '惠婷' },
  { id: 'm_07', name: '林世庭', leader: '和生' }
];

const mockEditorsData = {
  lineUserIdToName: {
    'U_SONGEN': '松恩',
    'U_HUITING': '蕭惠婷',
    'U_INACTIVE': '已停用幹部'
  },
  editors: {
    '松恩': {
      name: '松恩',
      alias: '松恩',
      lineUserId: 'U_SONGEN',
      lineDisplayName: 'ソンアン蔡松恩',
      active: true
    },
    '蕭惠婷': {
      name: '蕭惠婷',
      alias: '惠婷',
      lineUserId: 'U_HUITING',
      lineDisplayName: 'HuiTing 惠婷',
      active: true
    },
    '和生': {
      name: '林和生',
      alias: '和生',
      lineUserId: '',
      lineDisplayName: 'HeSheng',
      active: true
    },
    '已停用幹部': {
      name: '已停用幹部',
      lineUserId: 'U_INACTIVE',
      lineDisplayName: 'InactiveNick',
      active: false
    }
  }
};

async function runAllTests() {
  // 1. normalizeToDbMemberName 測試
  await test('normalizeToDbMemberName: 精準吻合保留完整姓名', () => {
    assert.strictEqual(normalizeToDbMemberName('蕭惠婷', mockMembers), '蕭惠婷');
  });

  await test('normalizeToDbMemberName: 幹部簡稱唯一對齊資料庫完整人名 (松恩 -> 蔡松恩)', () => {
    assert.strictEqual(normalizeToDbMemberName('松恩', mockMembers), '蔡松恩');
  });

  await test('normalizeToDbMemberName: 非名冊姓名原樣保留不被誤改', () => {
    assert.strictEqual(normalizeToDbMemberName('林博士', mockMembers), '林博士');
  });

  // 2. resolveLineSpeakerName 測試
  await test('resolveLineSpeakerName: 優先透過 lineUserIdToName + member 升級為完整姓名', () => {
    const res = resolveLineSpeakerName('U_SONGEN', 'ソンアン蔡松恩', mockEditorsData, mockMembers);
    assert.strictEqual(res.resolvedName, '蔡松恩');
    assert.strictEqual(res.matchedSource, 'editors_line_uid_map');
    assert.strictEqual(res.memberId, 'm_01');
  });

  await test('resolveLineSpeakerName: 透過 memberDocs.lineUserId 識別已綁定之一般信徒', () => {
    const res = resolveLineSpeakerName('U_MEMBER_XIAOMING', 'Ming✨', mockEditorsData, mockMembers);
    assert.strictEqual(res.resolvedName, '王小明');
    assert.strictEqual(res.matchedSource, 'member_line_uid');
    assert.strictEqual(res.memberId, 'm_04');
  });

  await test('resolveLineSpeakerName: 未匹配 UID 時透過 editors.lineDisplayName 對應資料庫姓名', () => {
    const res = resolveLineSpeakerName('U_OTHER', 'HuiTing 惠婷', mockEditorsData, mockMembers);
    assert.strictEqual(res.resolvedName, '蕭惠婷');
    assert.strictEqual(res.matchedSource, 'editors_display_name');
    assert.strictEqual(res.memberId, 'm_03');
  });

  await test('resolveLineSpeakerName: 一般信徒未在 editors 但 LINE 暱稱含資料庫人名 (如 "✨吳思潔🌱")', () => {
    const res = resolveLineSpeakerName('U_PLAIN_MEMBER', '✨吳思潔🌱', mockEditorsData, mockMembers);
    assert.strictEqual(res.resolvedName, '吳思潔');
    assert.strictEqual(res.matchedSource, 'member_substring_in_display_name');
    assert.strictEqual(res.memberId, 'm_05');
  });

  await test('resolveLineSpeakerName: 停用幹部不觸發幹部綁定，僅視情況回退至成員或 LINE 暱稱', () => {
    const res = resolveLineSpeakerName('U_INACTIVE', 'InactiveNick', mockEditorsData, mockMembers);
    assert.strictEqual(res.resolvedName, 'InactiveNick');
    assert.strictEqual(res.matchedSource, 'line_display_name_fallback');
    assert.strictEqual(res.memberId, null);
  });

  await test('resolveLineSpeakerName: 完全無關之陌生 LINE 名稱回傳原始暱稱', () => {
    const res = resolveLineSpeakerName('U_STRANGER', '新朋友大明', mockEditorsData, mockMembers);
    assert.strictEqual(res.resolvedName, '新朋友大明');
    assert.strictEqual(res.matchedSource, 'line_display_name_fallback');
  });

  // 3. normalizeSeminarNameField 測試
  await test('normalizeSeminarNameField: attendees 混合非名冊對象與含前綴之 LINE 暱稱能精準轉換並保留非名冊對象', () => {
    const normalized = normalizeSeminarNameField(
      '林博士, ソンアン蔡松恩, HuiTing 惠婷, 武田朋子',
      'ソンアン蔡松恩',
      '蔡松恩',
      mockEditorsData,
      mockMembers,
      true
    );
    assert.strictEqual(normalized, '林博士、蔡松恩、蕭惠婷、武田朋子');
  });

  await test('normalizeSeminarNameField: attendees 轉換後自動去重並將發話者 LINE 名稱統一為資料庫姓名', () => {
    const normalized = normalizeSeminarNameField(
      'ソンアン蔡松恩, 蔡松恩, 松恩, 王小明',
      'ソンアン蔡松恩',
      '蔡松恩',
      mockEditorsData,
      mockMembers,
      true
    );
    assert.strictEqual(normalized, '蔡松恩、王小明');
  });

  await test('normalizeSeminarNameField: memberName 保護非名冊新朋友姓名 (如 "林德耀") 不被誤改', () => {
    const normalized = normalizeSeminarNameField(
      '林德耀',
      'ソンアン蔡松恩',
      '蔡松恩',
      mockEditorsData,
      mockMembers,
      false
    );
    assert.strictEqual(normalized, '林德耀');
  });

  await test('normalizeSeminarNameField: memberName 若為發話者自己之 LINE 暱稱或含前綴完整名則對應 DB 人名', () => {
    const normalizedSelf = normalizeSeminarNameField(
      '✨張詠喆',
      '✨張詠喆',
      '張詠喆',
      mockEditorsData,
      mockMembers,
      false
    );
    assert.strictEqual(normalizedSelf, '張詠喆');
  });

  console.log(`\n🎉 全部 ${passedTests} 項姓名解析單元測試順利通過！`);
}

runAllTests().catch((err) => {
  console.error('Unit tests failed:', err);
  process.exit(1);
});
