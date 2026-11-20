/**
 * test_auth_handlers.js
 *
 * 單元測試：幹部 Google 方案 A+B 權限綁定、canEdit 同步與無個資公開名冊過濾
 */

const assert = require('assert');
const {
  normalizeEmail,
  buildMemberDirectoryEntry,
  computeSyncedAdminsEmails,
  resolveCadreBinding,
  rebuildMemberDirectory
} = require('../authHandlers');

console.log('🧪 開始執行幹部權限綁定與無個資名冊單元測試...\n');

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

async function runAllTests() {
  await test('normalizeEmail: 去除前後空白並轉換為小寫', () => {
    assert.strictEqual(normalizeEmail('  Tsai.SungEn@Gmail.COM  '), 'tsai.sungen@gmail.com');
    assert.strictEqual(normalizeEmail(null), '');
  });

  await test('buildMemberDirectoryEntry: 嚴格剔除電話、地址、生日、備註等個資欄位', () => {
    const entry = buildMemberDirectoryEntry('2020-01-01A', {
      name: ' 王小明 ',
      leader: ' 泰佑 ',
      part: ' 青年部 ',
      guide: ['蔡松恩', ''],
      phone: '0912345678',
      tel: '02-12345678',
      adress: '台北市中山區某路100號',
      born: '1999-05-05',
      note: '備註敏感資訊'
    });
    assert.deepStrictEqual(entry, {
      id: '2020-01-01A',
      name: '王小明',
      leader: '泰佑',
      part: '青年部',
      guide: ['蔡松恩']
    });
    assert.strictEqual('phone' in entry, false);
    assert.strictEqual('tel' in entry, false);
    assert.strictEqual('adress' in entry, false);
    assert.strictEqual('born' in entry, false);
    assert.strictEqual('note' in entry, false);
  });

  await test('buildMemberDirectoryEntry: 空姓名或無效 docId 回傳 null', () => {
    assert.strictEqual(buildMemberDirectoryEntry('id1', { name: '   ' }), null);
    assert.strictEqual(buildMemberDirectoryEntry('', { name: '王小明' }), null);
  });

  await test('resolveCadreBinding: 既有幹部簡稱升級完整全名並繼承或預設 canEdit=true', () => {
    const existingEditors = {
      editorList: ['松恩', '惠婷'],
      editors: {
        '松恩': { name: '松恩', lineUserId: 'U_SONGEN', roleTitle: '小組長', group: '松恩組', active: true }
      },
      lineUserIdToName: { 'U_SONGEN': '松恩' },
      emailToName: {}
    };
    const existingAdmins = { emails: ['superadmin@shumei.org'] };
    const result = resolveCadreBinding(existingEditors, existingAdmins, ['松恩', '惠婷'], {
      email: 'SongEn@gmail.com',
      uid: 'uid_songen',
      inputName: '蔡松恩',
      nowStr: '2026/11/21'
    });

    assert.strictEqual(result.finalNameKey, '蔡松恩');
    assert.strictEqual(result.canEdit, true);
    assert.strictEqual(result.emailToName['songen@gmail.com'], '蔡松恩');
    assert.strictEqual(result.lineUserIdToName['U_SONGEN'], '蔡松恩');
    assert.strictEqual(result.editorsMap['松恩'], undefined);
    assert.strictEqual(result.editorsMap['蔡松恩'].alias, '松恩');
    assert.strictEqual(result.editorsMap['蔡松恩'].email, 'songen@gmail.com');
    assert.strictEqual(result.adminsEmails.includes('superadmin@shumei.org'), true);
    assert.strictEqual(result.adminsEmails.includes('songen@gmail.com'), true);
  });

  await test('resolveCadreBinding: 既有幹部若已被管理員設為 canEdit=false 應維持唯讀權限且不列入 adminsEmails', () => {
    const existingEditors = {
      editorList: ['新助教'],
      editors: {
        '新助教': { name: '新助教', canEdit: false, active: true }
      }
    };
    const result = resolveCadreBinding(existingEditors, { emails: ['boss@gmail.com'] }, ['松恩'], {
      email: 'assistant@gmail.com',
      uid: 'uid_ast',
      inputName: '新助教'
    });
    assert.strictEqual(result.canEdit, false);
    assert.strictEqual(result.emailToName['assistant@gmail.com'], '新助教');
    assert.strictEqual(result.adminsEmails.includes('assistant@gmail.com'), false);
    assert.strictEqual(result.adminsEmails.includes('boss@gmail.com'), true);
  });

  await test('resolveCadreBinding: 非既有名冊的全新自填姓名預設為唯讀 (canEdit=false)', () => {
    const result = resolveCadreBinding({}, { emails: ['boss@gmail.com'] }, ['松恩', '泰佑'], {
      email: 'newcadre@gmail.com',
      uid: 'uid_new',
      inputName: '見習小張'
    });
    assert.strictEqual(result.finalNameKey, '見習小張');
    assert.strictEqual(result.canEdit, false);
    assert.strictEqual(result.emailToName['newcadre@gmail.com'], '見習小張');
    assert.strictEqual(result.adminsEmails.includes('newcadre@gmail.com'), false);
  });

  await test('resolveCadreBinding: 新名稱若已在既有 admins 白名單內應授與 canEdit=true', () => {
    const result = resolveCadreBinding({}, { emails: ['preapproved@gmail.com'] }, ['松恩'], {
      email: 'PreApproved@gmail.com',
      uid: 'uid_pre',
      inputName: '總會特派'
    });
    assert.strictEqual(result.canEdit, true);
    assert.strictEqual(result.adminsEmails.includes('preapproved@gmail.com'), true);
  });

  await test('computeSyncedAdminsEmails: 停用幹部或降為唯讀時自動移除 adminsEmails，同時保留超管信箱', () => {
    const synced = computeSyncedAdminsEmails(
      ['super@gmail.com', 'downgraded@gmail.com', 'inactive@gmail.com'],
      {
        'A': { email: 'activeedit@gmail.com', active: true, canEdit: true },
        'B': { email: 'downgraded@gmail.com', active: true, canEdit: false },
        'C': { email: 'inactive@gmail.com', active: false, canEdit: true }
      }
    );
    assert.deepStrictEqual(synced.sort(), ['activeedit@gmail.com', 'super@gmail.com']);
  });

  await test('resolveCadreBinding: 同一幹部更換綁定 Gmail 時應清除舊的 emailToName 與舊 admins 白名單', () => {
    const existingEditors = {
      editorList: ['泰佑'],
      editors: {
        '泰佑': { name: '泰佑', email: 'old@gmail.com', canEdit: true, active: true }
      },
      emailToName: { 'old@gmail.com': '泰佑' }
    };
    const result = resolveCadreBinding(existingEditors, { emails: ['old@gmail.com'] }, ['泰佑'], {
      email: 'new@gmail.com',
      uid: 'uid_taiyo',
      inputName: '泰佑'
    });
    assert.strictEqual(result.emailToName['old@gmail.com'], undefined);
    assert.strictEqual(result.emailToName['new@gmail.com'], '泰佑');
    assert.strictEqual(result.adminsEmails.includes('old@gmail.com'), false);
    assert.strictEqual(result.adminsEmails.includes('new@gmail.com'), true);
  });

  await test('rebuildMemberDirectory: 讀取 member 集合並排序寫入 info/member_directory (無 PII)', async () => {
    let writtenPayload = null;
    const mockDb = {
      collection(col) {
        if (col === 'member') {
          return {
            async get() {
              return {
                forEach(cb) {
                  cb({
                    id: '2022A',
                    data: () => ({ name: '王大明', leader: '泰佑', phone: '0911111111', adress: 'secret' })
                  });
                  cb({
                    id: '2021A',
                    data: () => ({ name: '丁小美', leader: '惠婷', tel: '0222222222', guide: ['蕭惠婷'] })
                  });
                }
              };
            }
          };
        }
        if (col === 'info') {
          return {
            doc(docId) {
              assert.strictEqual(docId, 'member_directory');
              return {
                async set(payload) {
                  writtenPayload = payload;
                }
              };
            }
          };
        }
        throw new Error('Unexpected collection ' + col);
      }
    };

    const count = await rebuildMemberDirectory(mockDb);
    assert.strictEqual(count, 2);
    assert.strictEqual(writtenPayload.count, 2);
    assert.strictEqual(writtenPayload.members.length, 2);
    // 確認成員清單不含敏感欄位
    writtenPayload.members.forEach((m) => {
      assert.strictEqual('phone' in m, false);
      assert.strictEqual('tel' in m, false);
      assert.strictEqual('adress' in m, false);
    });
  });

  console.log(`\n🎉 全部 ${passedTests} 項幹部權限與名冊同步單元測試順利通過！`);
}

runAllTests().catch((err) => {
  console.error('Auth handler tests failed:', err);
  process.exit(1);
});
