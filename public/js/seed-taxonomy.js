/**
 * 秀明自然農法 種子科屬種分類與採種地區編碼官方字典模組 (v2.2 方案B 無括號版)
 *
 * 資料來源（Google Drive 官方規範最高權威版本）：
 * - 秀明自然農法_種子科屬種分類與採種地區說明手冊_方案B選單分組與全變更履歷版 (v2.2)
 * - 秀明自然農法_種子科屬種分類與採種地區說明手冊_台灣全縣市無括號版 (v2.1)
 * - 秀明自然農法_種子科屬種分類與採種地區說明手冊_最新全字典無括號版 (v2.0)
 *
 * 安全原則：
 * - 本檔案僅包含公開之植物分類、標準品種、農法、採種地區字典與編碼演算函式。
 * - 嚴禁收錄任何會員姓名、電話、Email、地址或個人名冊資料。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ShumeiSeedTaxonomy = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = '2.2';
  const SPEC_TITLE = '秀明自然農法 種子科屬種分類與採種地區編碼全手冊 方案B架構無括號版';
  const LAST_UPDATED = '2026-09-27';

  // =========================================================================
  // 1. 作物科屬分類體系（8 大核心科屬 + 9 大延伸科屬 = 17 科屬，全面無括號）
  // =========================================================================

  const CORE_FAMILIES = Object.freeze({
    CU: Object.freeze({
      code: 'CU',
      name: '葫蘆科',
      tier: 'core',
      category: '瓜果類',
      latin: 'Cucurbitaceae',
      defaultVariety: 'ZC',
      examples: Object.freeze(['綠皮櫛瓜', '黑金南瓜', '金山木瓜南瓜', '白玉苦瓜', '圓筒絲瓜', '小玉西瓜', '大和西瓜'])
    }),
    FA: Object.freeze({
      code: 'FA',
      name: '豆科',
      tier: 'core',
      category: '豆類',
      latin: 'Fabaceae',
      defaultVariety: 'SB',
      examples: Object.freeze(['紅刀豆', '黑豆', '黃豆', '敏豆', '粉豆', '翼豆', '長豇豆', '豌豆', '鵲豆', '鷹嘴豆'])
    }),
    PO: Object.freeze({
      code: 'PO',
      name: '禾本科',
      tier: 'core',
      category: '糧食稻米',
      latin: 'Poaceae',
      defaultVariety: 'K39',
      examples: Object.freeze(['高雄139', '桃園3號', '台中秈10號', '龜治', '滋賀旭1', '紅糯米', '旱稻', '香米'])
    }),
    BR: Object.freeze({
      code: 'BR',
      name: '十字花科',
      tier: 'core',
      category: '根莖葉菜',
      latin: 'Brassicaceae',
      defaultVariety: 'RD',
      examples: Object.freeze(['青首宮重蘿蔔', '白玉蘿蔔', '梅花蘿蔔', '小松菜', '大葉芥菜', '包心芥菜', '結球甘藍', '紫球莖甘藍'])
    }),
    SO: Object.freeze({
      code: 'SO',
      name: '茄科',
      tier: 'core',
      category: '茄果類',
      latin: 'Solanaceae',
      defaultVariety: 'TM',
      examples: Object.freeze(['牛排番茄', '桃太郎番茄', '聖馬爾扎諾番茄', '紫色茄子', '綠色茄子', '白色茄子', '馬鈴薯'])
    }),
    AS: Object.freeze({
      code: 'AS',
      name: '菊科',
      tier: 'core',
      category: '菊科葉菜',
      latin: 'Asteraceae',
      defaultVariety: 'TG',
      examples: Object.freeze(['大葉日本茼蒿', '春菊', '細葉茼蒿', '鹿角萵苣', '福山萵苣', '柳川理想牛蒡'])
    }),
    MA: Object.freeze({
      code: 'MA',
      name: '錦葵科',
      tier: 'core',
      category: '特用作物',
      latin: 'Malvaceae',
      defaultVariety: 'OK',
      examples: Object.freeze(['黃秋葵', '紅秋葵', '綠秋葵', '島秋葵', '洛神花', '埃及黃麻'])
    }),
    LA: Object.freeze({
      code: 'LA',
      name: '唇形科',
      tier: 'core',
      category: '香草類',
      latin: 'Lamiaceae',
      defaultVariety: 'BS',
      examples: Object.freeze(['甜羅勒', '九層塔', '紅紫蘇', '青紫蘇', '綠薄荷'])
    })
  });

  const EXTENDED_FAMILIES = Object.freeze({
    AP: Object.freeze({
      code: 'AP',
      name: '繖形科',
      tier: 'extended',
      category: '根莖香辛類',
      latin: 'Apiaceae',
      defaultVariety: 'CR',
      examples: Object.freeze(['胡蘿蔔', '芹菜', '茴香', '芫荽', '蒔蘿'])
    }),
    AM: Object.freeze({
      code: 'AM',
      name: '莧科',
      tier: 'extended',
      category: '葉菜雜糧',
      latin: 'Amaranthaceae',
      defaultVariety: 'AM',
      examples: Object.freeze(['白莧菜', '紅莧菜', '菠菜', '甜菜根', '台灣紅藜'])
    }),
    AL: Object.freeze({
      code: 'AL',
      name: '石蒜科 蔥科',
      tier: 'extended',
      category: '蔥蒜類',
      latin: 'Amaryllidaceae',
      defaultVariety: 'ON',
      examples: Object.freeze(['青蔥', '洋蔥', '韭菜', '大蒜', '薤白'])
    }),
    CO: Object.freeze({
      code: 'CO',
      name: '旋花科',
      tier: 'extended',
      category: '葉菜塊根',
      latin: 'Convolvulaceae',
      defaultVariety: 'WSP',
      examples: Object.freeze(['空心菜', '甘藷'])
    }),
    PG: Object.freeze({
      code: 'PG',
      name: '蓼科',
      tier: 'extended',
      category: '雜糧作物',
      latin: 'Polygonaceae',
      defaultVariety: 'BW',
      examples: Object.freeze(['甜蕎', '苦蕎'])
    }),
    LI: Object.freeze({
      code: 'LI',
      name: '天門冬科 百合科',
      tier: 'extended',
      category: '鱗莖嫩莖類',
      latin: 'Liliaceae',
      defaultVariety: 'LIL',
      examples: Object.freeze(['蘆筍', '食用百合'])
    }),
    AR: Object.freeze({
      code: 'AR',
      name: '天南星科',
      tier: 'extended',
      category: '芋薯類',
      latin: 'Araceae',
      defaultVariety: 'TR',
      examples: Object.freeze(['水芋', '山芋'])
    }),
    ZI: Object.freeze({
      code: 'ZI',
      name: '薑科',
      tier: 'extended',
      category: '根莖香辛類',
      latin: 'Zingiberaceae',
      defaultVariety: 'GN',
      examples: Object.freeze(['生薑', '薑黃', '鬱金'])
    }),
    ZZ: Object.freeze({
      code: 'ZZ',
      name: '特用林木 其他科屬',
      tier: 'extended',
      category: '特用其他',
      latin: 'Miscellaneous',
      defaultVariety: 'ZZ',
      examples: Object.freeze(['台灣欒木'])
    })
  });

  const FAMILIES = Object.freeze(Object.assign({}, CORE_FAMILIES, EXTENDED_FAMILIES));
  const FAMILY_LIST = Object.freeze(Object.values(FAMILIES));

  // =========================================================================
  // 2. 農法代碼
  // =========================================================================

  const FARMING_METHODS = Object.freeze({
    S: Object.freeze({ code: 'S', name: '秀明自然農法', description: '無農藥 無肥料 自家採種多代' }),
    N: Object.freeze({ code: 'N', name: '廣義自然農法', description: '無化學肥料與農藥 自然栽培' }),
    O: Object.freeze({ code: 'O', name: '有機栽培', description: '有機栽培標準' }),
    C: Object.freeze({ code: 'C', name: '慣行農法', description: '一般慣行栽培' })
  });

  const FARMING_METHOD_LIST = Object.freeze(Object.values(FARMING_METHODS));

  // =========================================================================
  // 3. 採種國家與地區完整字典（台灣全 22 縣市無括號版 + 日本方案B 8大分區 47都道府縣 + 國際原種）
  // =========================================================================

  const COUNTRIES = Object.freeze({
    TW: Object.freeze({ code: 'TW', name: '台灣' }),
    JP: Object.freeze({ code: 'JP', name: '日本' }),
    PE: Object.freeze({ code: 'PE', name: '秘魯' }),
    ES: Object.freeze({ code: 'ES', name: '西班牙' }),
    US: Object.freeze({ code: 'US', name: '美國' })
  });

  const TAIWAN_COUNTIES = Object.freeze([
    Object.freeze({ code: 'TW01', name: '基隆市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW02', name: '台北市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW03', name: '新北市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW04', name: '桃園市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW05', name: '新竹市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW06', name: '新竹縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW07', name: '苗栗縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW08', name: '台中市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW09', name: '彰化縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW10', name: '南投縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW11', name: '雲林縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW12', name: '嘉義市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW13', name: '嘉義縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW14', name: '台南市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW15', name: '高雄市', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW16', name: '屏東縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW17', name: '宜蘭縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW18', name: '花蓮縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW19', name: '台東縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW20', name: '澎湖縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW21', name: '金門縣', country: 'TW', area: '台灣 全縣市' }),
    Object.freeze({ code: 'TW22', name: '連江縣', country: 'TW', area: '台灣 全縣市' })
  ]);

  const TAIWAN_REGIONS_MAP = Object.freeze(
    TAIWAN_COUNTIES.reduce(function (acc, item) {
      acc[item.code] = item;
      return acc;
    }, {})
  );

  const JAPAN_PREFECTURES = Object.freeze([
    Object.freeze({ code: 'JP01', name: '北海道', country: 'JP', area: '北海道' }),
    Object.freeze({ code: 'JP02', name: '青森縣', country: 'JP', area: '本州 東北' }),
    Object.freeze({ code: 'JP03', name: '岩手縣', country: 'JP', area: '本州 東北' }),
    Object.freeze({ code: 'JP04', name: '宮城縣', country: 'JP', area: '本州 東北' }),
    Object.freeze({ code: 'JP05', name: '秋田縣', country: 'JP', area: '本州 東北' }),
    Object.freeze({ code: 'JP06', name: '山形縣', country: 'JP', area: '本州 東北' }),
    Object.freeze({ code: 'JP07', name: '福島縣', country: 'JP', area: '本州 東北' }),
    Object.freeze({ code: 'JP08', name: '茨城縣', country: 'JP', area: '本州 關東' }),
    Object.freeze({ code: 'JP09', name: '栃木縣', country: 'JP', area: '本州 關東' }),
    Object.freeze({ code: 'JP10', name: '群馬縣', country: 'JP', area: '本州 關東' }),
    Object.freeze({ code: 'JP11', name: '埼玉縣', country: 'JP', area: '本州 關東' }),
    Object.freeze({ code: 'JP12', name: '千葉縣', country: 'JP', area: '本州 關東' }),
    Object.freeze({ code: 'JP13', name: '東京都', country: 'JP', area: '本州 關東' }),
    Object.freeze({ code: 'JP14', name: '神奈川縣', country: 'JP', area: '本州 關東' }),
    Object.freeze({ code: 'JP15', name: '新潟縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP16', name: '富山縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP17', name: '石川縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP18', name: '福井縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP19', name: '山梨縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP20', name: '長野縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP21', name: '岐阜縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP22', name: '靜岡縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP23', name: '愛知縣', country: 'JP', area: '本州 中部' }),
    Object.freeze({ code: 'JP24', name: '滋賀縣', country: 'JP', area: '本州 近畿' }),
    Object.freeze({ code: 'JP25', name: '京都府', country: 'JP', area: '本州 近畿' }),
    Object.freeze({ code: 'JP26', name: '大阪府', country: 'JP', area: '本州 近畿' }),
    Object.freeze({ code: 'JP27', name: '兵庫縣', country: 'JP', area: '本州 近畿' }),
    Object.freeze({ code: 'JP28', name: '奈良縣', country: 'JP', area: '本州 近畿' }),
    Object.freeze({ code: 'JP29', name: '和歌山縣', country: 'JP', area: '本州 近畿' }),
    Object.freeze({ code: 'JP30', name: '鳥取縣', country: 'JP', area: '本州 中國' }),
    Object.freeze({ code: 'JP31', name: '島根縣', country: 'JP', area: '本州 中國' }),
    Object.freeze({ code: 'JP32', name: '岡山縣', country: 'JP', area: '本州 中國' }),
    Object.freeze({ code: 'JP33', name: '廣島縣', country: 'JP', area: '本州 中國' }),
    Object.freeze({ code: 'JP34', name: '山口縣', country: 'JP', area: '本州 中國' }),
    Object.freeze({ code: 'JP35', name: '德島縣', country: 'JP', area: '四國' }),
    Object.freeze({ code: 'JP36', name: '香川縣', country: 'JP', area: '四國' }),
    Object.freeze({ code: 'JP37', name: '愛媛縣', country: 'JP', area: '四國' }),
    Object.freeze({ code: 'JP38', name: '高知縣', country: 'JP', area: '四國' }),
    Object.freeze({ code: 'JP39', name: '福岡縣', country: 'JP', area: '九州與沖繩' }),
    Object.freeze({ code: 'JP40', name: '佐賀縣', country: 'JP', area: '九州與沖繩' }),
    Object.freeze({ code: 'JP41', name: '長崎縣', country: 'JP', area: '九州與沖繩' }),
    Object.freeze({ code: 'JP42', name: '熊本縣', country: 'JP', area: '九州與沖繩' }),
    Object.freeze({ code: 'JP43', name: '大分縣', country: 'JP', area: '九州與沖繩' }),
    Object.freeze({ code: 'JP44', name: '宮崎縣', country: 'JP', area: '九州與沖繩' }),
    Object.freeze({ code: 'JP45', name: '鹿兒島縣', country: 'JP', area: '九州與沖繩' }),
    Object.freeze({ code: 'JP46', name: '沖繩縣', country: 'JP', area: '九州與沖繩' }),
    Object.freeze({ code: 'JP47', name: '三重縣', country: 'JP', area: '本州 近畿' })
  ]);

  const JAPAN_REGIONS_MAP = Object.freeze(
    JAPAN_PREFECTURES.reduce(function (acc, item) {
      acc[item.code] = item;
      return acc;
    }, {})
  );

  // 方案 B：日本 8 大分區（JP47 三重縣歸入本州 近畿）
  const JAPAN_REGIONS_BY_AREA = Object.freeze({
    '北海道': Object.freeze([JAPAN_REGIONS_MAP.JP01]),
    '本州 東北': Object.freeze([
      JAPAN_REGIONS_MAP.JP02, JAPAN_REGIONS_MAP.JP03, JAPAN_REGIONS_MAP.JP04,
      JAPAN_REGIONS_MAP.JP05, JAPAN_REGIONS_MAP.JP06, JAPAN_REGIONS_MAP.JP07
    ]),
    '本州 關東': Object.freeze([
      JAPAN_REGIONS_MAP.JP08, JAPAN_REGIONS_MAP.JP09, JAPAN_REGIONS_MAP.JP10,
      JAPAN_REGIONS_MAP.JP11, JAPAN_REGIONS_MAP.JP12, JAPAN_REGIONS_MAP.JP13,
      JAPAN_REGIONS_MAP.JP14
    ]),
    '本州 中部': Object.freeze([
      JAPAN_REGIONS_MAP.JP15, JAPAN_REGIONS_MAP.JP16, JAPAN_REGIONS_MAP.JP17,
      JAPAN_REGIONS_MAP.JP18, JAPAN_REGIONS_MAP.JP19, JAPAN_REGIONS_MAP.JP20,
      JAPAN_REGIONS_MAP.JP21, JAPAN_REGIONS_MAP.JP22, JAPAN_REGIONS_MAP.JP23
    ]),
    '本州 近畿': Object.freeze([
      JAPAN_REGIONS_MAP.JP24, JAPAN_REGIONS_MAP.JP25, JAPAN_REGIONS_MAP.JP26,
      JAPAN_REGIONS_MAP.JP27, JAPAN_REGIONS_MAP.JP28, JAPAN_REGIONS_MAP.JP29,
      JAPAN_REGIONS_MAP.JP47
    ]),
    '本州 中國': Object.freeze([
      JAPAN_REGIONS_MAP.JP30, JAPAN_REGIONS_MAP.JP31, JAPAN_REGIONS_MAP.JP32,
      JAPAN_REGIONS_MAP.JP33, JAPAN_REGIONS_MAP.JP34
    ]),
    '四國': Object.freeze([
      JAPAN_REGIONS_MAP.JP35, JAPAN_REGIONS_MAP.JP36, JAPAN_REGIONS_MAP.JP37,
      JAPAN_REGIONS_MAP.JP38
    ]),
    '九州與沖繩': Object.freeze([
      JAPAN_REGIONS_MAP.JP39, JAPAN_REGIONS_MAP.JP40, JAPAN_REGIONS_MAP.JP41,
      JAPAN_REGIONS_MAP.JP42, JAPAN_REGIONS_MAP.JP43, JAPAN_REGIONS_MAP.JP44,
      JAPAN_REGIONS_MAP.JP45, JAPAN_REGIONS_MAP.JP46
    ])
  });

  const INTERNATIONAL_REGIONS = Object.freeze([
    Object.freeze({ code: 'PE', name: '秘魯', country: 'PE', area: '國際原種產地' }),
    Object.freeze({ code: 'ES', name: '西班牙', country: 'ES', area: '國際原種產地' }),
    Object.freeze({ code: 'US', name: '美國', country: 'US', area: '國際原種產地' })
  ]);

  const REGION_GROUPS_PLAN_B = Object.freeze([
    Object.freeze({ groupKey: 'TW', label: '台灣 全縣市', country: 'TW', regions: TAIWAN_COUNTIES }),
    Object.freeze({ groupKey: 'JP_HOKKAIDO', label: '日本 北海道', country: 'JP', regions: JAPAN_REGIONS_BY_AREA['北海道'] }),
    Object.freeze({ groupKey: 'JP_TOHOKU', label: '日本 本州 東北', country: 'JP', regions: JAPAN_REGIONS_BY_AREA['本州 東北'] }),
    Object.freeze({ groupKey: 'JP_KANTO', label: '日本 本州 關東', country: 'JP', regions: JAPAN_REGIONS_BY_AREA['本州 關東'] }),
    Object.freeze({ groupKey: 'JP_CHUBU', label: '日本 本州 中部', country: 'JP', regions: JAPAN_REGIONS_BY_AREA['本州 中部'] }),
    Object.freeze({ groupKey: 'JP_KINKI', label: '日本 本州 近畿', country: 'JP', regions: JAPAN_REGIONS_BY_AREA['本州 近畿'] }),
    Object.freeze({ groupKey: 'JP_CHUGOKU', label: '日本 本州 中國', country: 'JP', regions: JAPAN_REGIONS_BY_AREA['本州 中國'] }),
    Object.freeze({ groupKey: 'JP_SHIKOKU', label: '日本 四國', country: 'JP', regions: JAPAN_REGIONS_BY_AREA['四國'] }),
    Object.freeze({ groupKey: 'JP_KYUSHU_OKINAWA', label: '日本 九州與沖繩', country: 'JP', regions: JAPAN_REGIONS_BY_AREA['九州與沖繩'] }),
    Object.freeze({ groupKey: 'INTL', label: '國際原種產地', country: 'INTL', regions: INTERNATIONAL_REGIONS })
  ]);

  const ALL_REGIONS_MAP = Object.freeze(
    TAIWAN_COUNTIES.concat(JAPAN_PREFECTURES, INTERNATIONAL_REGIONS).reduce(function (acc, item) {
      acc[item.code] = item;
      return acc;
    }, {})
  );

  // =========================================================================
  // 4. 網站系統內建標準品種完整清單（官方 v2.2 表列全 173 筆，無括號）
  // =========================================================================

  const RAW_STANDARD_VARIETIES = [
    [1, 'K39', '高雄139', 'PO', '禾本科'],
    [2, 'T03', '桃園3', 'PO', '禾本科'],
    [3, 'K47', '高雄147', 'PO', '禾本科'],
    [4, 'KAM', '龜治', 'PO', '禾本科'],
    [5, 'SGA', '滋賀旭1', 'PO', '禾本科'],
    [6, 'T06', '桃園6', 'PO', '禾本科'],
    [7, 'TA4', '台梗4號', 'PO', '禾本科'],
    [8, 'TA9', '台梗9號', 'PO', '禾本科'],
    [9, 'TA8', '台梗8號', 'PO', '禾本科'],
    [10, 'N16', '台南16', 'PO', '禾本科'],
    [11, 'C65', '台中65號', 'PO', '禾本科'],
    [12, 'C10', '台中秈10', 'PO', '禾本科'],
    [13, 'C97', '台中秈197', 'PO', '禾本科'],
    [14, 'TY5', '桃園5號', 'PO', '禾本科'],
    [15, 'BL1', '秈糯黑米', 'PO', '禾本科'],
    [16, 'RE1', '紅糯米', 'PO', '禾本科'],
    [17, 'T21', '台農21', 'PO', '禾本科'],
    [18, 'LG1', '秈長糯米', 'PO', '禾本科'],
    [19, 'WG1', '圓糯1', 'PO', '禾本科'],
    [20, 'RG1', '紅糯米', 'PO', '禾本科'],
    [21, 'PG1', '紅糯米', 'PO', '禾本科'],
    [22, 'ZHA', '旱稻', 'PO', '禾本科'],
    [23, 'tha', '泰國香米', 'PO', '禾本科'],
    [24, 't77', '益全香米 台農77號', 'PO', '禾本科'],
    [25, 't22', '台農秈22號', 'PO', '禾本科'],
    [26, 'bas', '巴斯馬蒂香米', 'PO', '禾本科'],
    [27, 'PLU', '梅花蘿蔔', 'BR', '十字花科'],
    [28, 'WH1', '白玉蘿蔔', 'BR', '十字花科'],
    [29, 'HON', '本部青首蘿蔔', 'BR', '十字花科'],
    [30, 'AZU', '小豆畑青首蘿蔔', 'BR', '十字花科'],
    [31, 'RER', '紅蘿蔔', 'BR', '十字花科'],
    [32, 'WHR', '白蘿蔔', 'BR', '十字花科'],
    [33, 'BLR', '黑蘿蔔', 'BR', '十字花科'],
    [34, '', '圓蘿蔔', 'BR', '十字花科'],
    [35, 'CSS', '中生成功', 'BR', '十字花科'],
    [36, 'WK1', '烏崁1', 'BR', '十字花科'],
    [37, 'BR1', '西蘭1', 'BR', '十字花科'],
    [38, 'PCR', '紫球莖甘藍', 'BR', '十字花科'],
    [39, 'FOL', '大葉芥菜', 'BR', '十字花科'],
    [40, 'MUL', '多裂葉芥', 'BR', '十字花科'],
    [41, 'CZE', '包心芥菜', 'BR', '十字花科'],
    [42, 'WAS', '芥芥菜', 'BR', '十字花科'],
    [43, 'GEM', '抱子芥', 'BR', '十字花科'],
    [44, 'GRC', '細葉芥', 'BR', '十字花科'],
    [45, 'TSA', '榨菜 大頭芥', 'BR', '十字花科'],
    [46, 'TSE', '結球芥', 'BR', '十字花科'],
    [47, 'MEG', '大心芥菜', 'BR', '十字花科'],
    [48, 'YAM', '大和西瓜', 'CU', '葫蘆科'],
    [49, 'VU', '小玉西瓜', 'CU', '葫蘆科'],
    [50, 'ANG', '小黃瓜', 'CU', '葫蘆科'],
    [51, 'SAT', '黃瓜', 'CU', '葫蘆科'],
    [52, 'SP', '木鱉果', 'CU', '葫蘆科'],
    [53, 'BEE', '牛排番茄', 'SO', '茄科'],
    [54, 'MOM', '桃太郎番茄', 'SO', '茄科'],
    [55, 'SAN', '聖馬爾扎諾番茄', 'SO', '茄科'],
    [56, '', '褐皮馬鈴薯', 'SO', '茄科'],
    [57, '', '愛達荷州褐皮馬鈴薯', 'SO', '茄科'],
    [58, '', '紅皮品種', 'FA', '豆科'],
    [59, '', '黃肉馬鈴薯', 'SO', '茄科'],
    [60, '', 'Peruvian Purple', 'SO', '茄科'],
    [61, '', 'Purple Majesty', 'FA', '豆科'],
    [62, '', 'Russian Banana', 'SO', '茄科'],
    [63, '', 'French Fingerling', 'SO', '茄科'],
    [64, '', 'Yukon Gold', 'FA', '豆科'],
    [65, '', 'Charlotte', 'SO', '茄科'],
    [66, '', 'Red Norland', 'SO', '茄科'],
    [67, '', 'Desiree', 'SO', '茄科'],
    [68, '', 'White Rose', 'FA', '豆科'],
    [69, '', 'Kennebec', 'SO', '茄科'],
    [70, 'PUR', '紫色茄子', 'SO', '茄科'],
    [71, 'GRE', '綠色茄子', 'SO', '茄科'],
    [72, 'WHI', '白色茄子', 'SO', '茄科'],
    [73, 'STR', '條紋茄子', 'SO', '茄科'],
    [74, 'WHI', '白色茄子', 'SO', '茄科'],
    [75, 'WSB', '白仁敏豆 FM-268', 'FA', '豆科'],
    [76, 'MSB', '敏豆300', 'FA', '豆科'],
    [77, 'C02', '台中2號', 'FA', '豆科'],
    [78, 'C03', '台中3號', 'FA', '豆科'],
    [79, 'C05', '台中5號', 'FA', '豆科'],
    [80, 'C04', '台中4號', 'FA', '豆科'],
    [81, 'PHM', '白雪敏豆', 'FA', '豆科'],
    [82, 'TKM', '泰國敏豆', 'FA', '豆科'],
    [83, 'C01', '台中1號', 'FA', '豆科'],
    [84, 'HJM', '黃仁敏豆', 'FA', '豆科'],
    [85, 'C02', '台中2號 扁珍', 'FA', '豆科'],
    [86, 'WSB', '白粉豆 FM-299', 'FA', '豆科'],
    [87, 'SFT', '短莢粉豆', 'FA', '豆科'],
    [88, 'PTF', '屏東粉豆', 'FA', '豆科'],
    [89, 'WFL', '白花大菜豆', 'FA', '豆科'],
    [90, 'C09', '台中9號', 'FA', '豆科'],
    [91, 'C11', '台中11號', 'FA', '豆科'],
    [92, 'C12', '台中12號', 'FA', '豆科'],
    [93, 'C16', '台中16號', 'FA', '豆科'],
    [94, 'C14', '台中14號', 'FA', '豆科'],
    [95, 'M01', '明豐1號', 'FA', '豆科'],
    [96, 'CHY', '青小圓豌豆', 'FA', '豆科'],
    [97, 'HSC', '新珍', 'FA', '豆科'],
    [98, 'C13', '台中13號', 'FA', '豆科'],
    [99, 'C17', '台中17號', 'FA', '豆科'],
    [100, 'C15', '台中15號', 'FA', '豆科'],
    [101, 'K10', '高雄10號', 'FA', '豆科'],
    [102, 'N10', '台南10號', 'FA', '豆科'],
    [103, 'H01', '花蓮1號', 'FA', '豆科'],
    [104, 'K09', '高雄9號', 'FA', '豆科'],
    [105, 'H02', '花蓮2號', 'FA', '豆科'],
    [106, 'CG', '嘉大金珠', 'FA', '豆科'],
    [107, 'T01', '桃園1號', 'FA', '豆科'],
    [108, 'C01', '台中1號', 'FA', '豆科'],
    [109, 'N09', '台南9號', 'FA', '豆科'],
    [110, 'N05', '台南5號 黃仁黑豆', 'FA', '豆科'],
    [111, 'N03', '台南3號 青仁黑豆', 'FA', '豆科'],
    [112, 'N11', '台南11號 青仁黑豆', 'FA', '豆科'],
    [113, 'HCB', '恆春黑豆', 'FA', '豆科'],
    [114, 'N08', '台南8號黃仁黑豆', 'FA', '豆科'],
    [115, 'HWB', '虎尾青皮豆', 'FA', '豆科'],
    [116, 'N06', '台南6號', 'FA', '豆科'],
    [117, 'K07', '高雄7號 黑密丹波', 'FA', '豆科'],
    [118, 'K08', '高雄8號 冬蜜', 'FA', '豆科'],
    [119, 'K09', '高雄9號 綠晶', 'FA', '豆科'],
    [120, 'K11', '高雄11號 香蜜', 'FA', '豆科'],
    [121, 'K12', '高雄12號 綠翡翠', 'FA', '豆科'],
    [122, 'K13', '高雄13號 綠水晶', 'FA', '豆科'],
    [123, 'N04', '台南4號', 'FA', '豆科'],
    [124, 'N07', '台南7號', 'FA', '豆科'],
    [125, 'N03', '台南3號', 'FA', '豆科'],
    [126, 'N05', '台南5號', 'FA', '豆科'],
    [127, 'TFG', '三尺青皮', 'FA', '豆科'],
    [128, 'MCA', '滿州豇豆', 'FA', '豆科'],
    [129, 'WHB', '白皮白仁', 'FA', '豆科'],
    [130, 'BLB', '白皮黑仁', 'FA', '豆科'],
    [131, 'REB', '白皮紅仁', 'FA', '豆科'],
    [132, 'SPB', '白皮花仁', 'FA', '豆科'],
    [133, 'HUJ', '紅皮紅仁', 'FA', '豆科'],
    [134, 'HEJ', '紅皮黑仁', 'FA', '豆科'],
    [135, 'TAL', '大陸紅皮豇豆', 'FA', '豆科'],
    [136, '8YT', '八月豆', 'FA', '豆科'],
    [137, 'HPS', '花皮菜豆', 'FA', '豆科'],
    [138, 'K05', '高雄5號', 'FA', '豆科'],
    [139, 'K06', '高雄6號', 'FA', '豆科'],
    [140, 'K07', '高雄7號', 'FA', '豆科'],
    [141, 'K08', '高雄8號 紅蜜', 'FA', '豆科'],
    [142, 'K09', '高雄9號 紅寶', 'FA', '豆科'],
    [143, 'K10', '高雄10號 紅玉', 'FA', '豆科'],
    [144, 'KAB', '卡布里鷹嘴豆', 'FA', '豆科'],
    [145, 'DES', '迪西鷹嘴豆', 'FA', '豆科'],
    [146, 'N09', '台南9號', 'FA', '豆科'],
    [147, 'N11', '台南11號', 'FA', '豆科'],
    [148, 'N13', '台南13號', 'FA', '豆科'],
    [149, 'N14', '台南14號', 'FA', '豆科'],
    [150, 'N18', '台南18號', 'FA', '豆科'],
    [151, 'N19', '台南19號', 'FA', '豆科'],
    [152, 'N20', '台南20號', 'FA', '豆科'],
    [153, 'TN6', '台農6號', 'FA', '豆科'],
    [154, 'KM1', '金門1號', 'FA', '豆科'],
    [155, 'KM2', '金門2號', 'FA', '豆科'],
    [156, 'N16', '台南16號', 'PO', '禾本科'],
    [157, 'N17', '台南17號', 'FA', '豆科'],
    [158, 'BOK', '黑金剛', 'FA', '豆科'],
    [159, 'K08', '高雄8號 紅蜜', 'FA', '豆科'],
    [160, 'K09', '高雄9號 紅寶', 'FA', '豆科'],
    [161, 'K10', '高雄10號 紅玉', 'FA', '豆科'],
    [162, 'TT1', '台東1號 青翠', 'FA', '豆科'],
    [163, 'TT2', '台東2號 春豐', 'FA', '豆科'],
    [164, 'PSW', '紫花翼豆', 'FA', '豆科'],
    [165, 'FLW', '扁型翼豆', 'FA', '豆科'],
    [166, 'LTW', '龍豆 楊桃豆 翼豆', 'FA', '豆科'],
    [167, 'HHH', '紅繡鞋扁豆', 'FA', '豆科'],
    [168, 'WFH', '白花鵲豆 白肉豆', 'FA', '豆科'],
    [169, 'GPH', '綠莢鵲豆', 'FA', '豆科'],
    [170, 'YO1', '黃秋葵', 'MA', '錦葵科'],
    [171, 'IO1', '島秋葵', 'MA', '錦葵科'],
    [172, 'G01', '綠秋葵', 'MA', '錦葵科'],
    [173, 'HE', '台灣欒木', 'ZZ', '特用林木']
  ];

  const STANDARD_VARIETIES = Object.freeze(
    RAW_STANDARD_VARIETIES.map(function (row) {
      return Object.freeze({
        itemNumber: row[0],
        code: row[1],
        normalizedCode: row[1] ? row[1].toUpperCase() : '',
        name: row[2],
        familyCode: row[3],
        familyName: row[4]
      });
    })
  );

  // 關鍵字自動推導對照表（整合官方 173 品種、套件推導與 2025-12 實務編碼）
  const KEYWORD_VARIETY_CODES = Object.freeze([
    ['櫛瓜', 'ZC'], ['zucchini', 'ZC'],
    ['青仁黑豆', 'N03'], ['黃仁黑豆', 'N05'], ['恆春黑豆', 'HCB'], ['黑豆', 'SB'],
    ['紅刀豆', 'CD'], ['刀豆', 'CD'],
    ['紫花翼豆', 'PSW'], ['扁型翼豆', 'FLW'], ['翼豆', 'LTW'], ['楊桃豆', 'LTW'], ['龍豆', 'LTW'],
    ['高雄139', 'K39'], ['139', 'K39'], ['高雄147', 'K47'], ['桃園3', 'T03'], ['台中秈10', 'C10'],
    ['龜治', 'KAM'], ['滋賀旭', 'SGA'], ['旱稻', 'ZHA'], ['水稻', 'RC'], ['高粱', 'SOR'],
    ['南瓜', 'PK'], ['苦瓜', 'BIT'], ['冬瓜', 'WG'], ['絲瓜', 'LOF'],
    ['小玉西瓜', 'VU'], ['大和西瓜', 'YAM'], ['西瓜', 'WM'], ['甜瓜', 'ML'], ['洋香瓜', 'ML'], ['香瓜', 'ML'],
    ['小黃瓜', 'ANG'], ['黃瓜', 'SAT'], ['木鱉果', 'SP'],
    ['牛排番茄', 'BEE'], ['桃太郎', 'MOM'], ['聖馬爾扎諾', 'SAN'], ['番茄', 'TM'], ['tomato', 'TM'],
    ['辣椒', 'CHL'], ['甜椒', 'PEP'], ['枸杞', 'GB'], ['菸草', 'TOB'],
    ['紫茄', 'PUR'], ['紫色茄子', 'PUR'], ['綠茄', 'GRE'], ['綠色茄子', 'GRE'],
    ['白茄', 'WHI'], ['白色茄子', 'WHI'], ['條紋茄子', 'STR'], ['茄子', 'EGG'],
    ['梅花蘿蔔', 'PLU'], ['白玉蘿蔔', 'WH1'], ['青首', 'HON'], ['蘿蔔', 'RD'],
    ['大葉芥菜', 'FOL'], ['包心芥菜', 'CZE'], ['高麗菜', 'CAB'], ['甘藍', 'CAB'], ['芥菜', 'MUS'],
    ['茼蒿', 'TG'], ['春菊', 'CHR'], ['萵苣', 'LET'], ['牛蒡', 'BUR'], ['萬壽菊', 'MRG'], ['馬齒莧', 'MT'],
    ['黃秋葵', 'YO1'], ['島秋葵', 'IO1'], ['綠秋葵', 'G01'], ['秋葵', 'OK'], ['黃麻', 'JUT'], ['洛神', 'ROS'],
    ['羅勒', 'BS'], ['九層塔', 'BS'], ['紫蘇', 'PER'], ['薄荷', 'MIN'],
    ['胡蘿蔔', 'CR'], ['紅蘿蔔', 'RER'], ['芹菜', 'CEL'], ['茴香', 'FEN'], ['芫荽', 'COR'], ['香菜', 'COR'],
    ['白莧', 'WH'], ['紅莧', 'RE'], ['刺莧', 'SAM'], ['莧菜', 'AM'], ['杏菜', 'AM'], ['紅藜', 'QUI'], ['菠菜', 'SPI'],
    ['空心菜', 'WSP'], ['蕹菜', 'WSP'], ['甘藷', 'SWP'], ['地瓜', 'SWP'],
    ['韭菜', 'CHK'], ['青蔥', 'SCAL'], ['洋蔥', 'ON'], ['大蒜', 'GAR'],
    ['百合', 'LIL'], ['蘆筍', 'ASP'],
    ['蝶豆', 'BTP'], ['豆薯', 'JIC'], ['花四季豆', 'HPS'], ['花皮菜豆', 'HPS'],
    ['決明', 'CAS'], ['無患子', 'SAP'], ['鳳仙', 'BAL'], ['牽牛', 'MG'], ['台灣欒木', 'HE']
  ]);

  // =========================================================================
  // 5. 儲位、代數與田間守則（無括號）
  // =========================================================================

  const STORAGE_LOCATIONS = Object.freeze([
    Object.freeze({ code: 'ST-01', name: 'ST-01 常溫竹炭呼吸地窖', description: '無電網低溫乾燥地窖 適合瓜果豆類與穀物' }),
    Object.freeze({ code: 'ST-02', name: 'ST-02 雙層蒸發陶冷藏罐', description: '自然降溫 適合茄科與葉菜特用作物' }),
    Object.freeze({ code: 'ST-03', name: 'ST-03 官方深冷恆溫種子庫', description: '精密恆溫恆濕 封存跨世代原原種與稻米雜糧' }),
    Object.freeze({ code: 'ST-04', name: 'ST-04 現場交流暫時展示倉', description: '交流會現場暫存與即時出庫展示架' })
  ]);

  const GENERATION_OPTIONS = Object.freeze([
    Object.freeze({ value: 1, label: '第 1 代 首次自留種' }),
    Object.freeze({ value: 2, label: '第 2 代' }),
    Object.freeze({ value: 3, label: '第 3 代 穩定適應風土' }),
    Object.freeze({ value: 4, label: '第 4 代' }),
    Object.freeze({ value: 5, label: '第 5 代 純化優選' }),
    Object.freeze({ value: 6, label: '第 6 代' }),
    Object.freeze({ value: 8, label: '第 8 代 老農家種' }),
    Object.freeze({ value: 10, label: '第 10 代以上 傳家在來種' })
  ]);

  const FIELD_RULES = Object.freeze([
    '零農藥零肥料：維持純淨土壤，完全無施用任何化學肥料、有機肥料與動物性堆肥。',
    '安全花粉隔離：蟲媒授粉作物維持 500 公尺以上物理隔離或套袋；自花授粉作物維持 3 至 5 公尺隔離。',
    '嚴格母株選拔：於田間挑選長勢最強健、風味純正之植株留種。',
    '世代標註：標籤需載明自家採種代數，忠實記錄適應本地風土代數。'
  ]);

  // =========================================================================
  // 6. 查詢與正規化工具函式
  // =========================================================================

  function normalizeText(value) {
    return String(value == null ? '' : value).trim();
  }

  function normalizeTaiwanVariant(text) {
    return normalizeText(text).replace(/臺/g, '台');
  }

  function normalizePhone(phone) {
    return String(phone == null ? '' : phone).replace(/\D/g, '');
  }

  function getFamilyInfo(codeOrName) {
    const raw = normalizeText(codeOrName);
    if (!raw) return null;
    const upper = raw.toUpperCase();
    if (FAMILIES[upper]) return FAMILIES[upper];
    if (upper === 'OTHER' || upper === 'SP') return FAMILIES.ZZ;

    for (let i = 0; i < FAMILY_LIST.length; i += 1) {
      const f = FAMILY_LIST[i];
      if (f.name === raw || f.name.indexOf(raw) !== -1 || raw.indexOf(f.name) !== -1) {
        return f;
      }
    }
    if (raw === '特用林木' || raw === '其他科屬' || raw === '其他') return FAMILIES.ZZ;
    if (raw === '蔥科' || raw === '石蒜科') return FAMILIES.AL;
    if (raw === '百合科' || raw === '天門冬科') return FAMILIES.LI;
    return null;
  }

  function getMethodInfo(codeOrName) {
    const raw = normalizeText(codeOrName);
    if (!raw) return null;
    const upper = raw.toUpperCase();
    if (FARMING_METHODS[upper]) return FARMING_METHODS[upper];

    for (let i = 0; i < FARMING_METHOD_LIST.length; i += 1) {
      const m = FARMING_METHOD_LIST[i];
      if (m.name === raw || raw.indexOf(m.name) !== -1) return m;
    }
    if (raw.indexOf('秀明') !== -1) return FARMING_METHODS.S;
    if (raw.indexOf('自然') !== -1) return FARMING_METHODS.N;
    if (raw.indexOf('有機') !== -1) return FARMING_METHODS.O;
    if (raw.indexOf('慣行') !== -1 || raw.indexOf('一般') !== -1 || raw.indexOf('友善') !== -1) return FARMING_METHODS.C;
    return null;
  }

  function getRegionInfo(codeOrName) {
    const raw = normalizeText(codeOrName);
    if (!raw) return null;
    const upper = raw.toUpperCase();
    if (ALL_REGIONS_MAP[upper]) return ALL_REGIONS_MAP[upper];

    const normalized = normalizeTaiwanVariant(raw);
    const allRegions = TAIWAN_COUNTIES.concat(JAPAN_PREFECTURES, INTERNATIONAL_REGIONS);
    for (let i = 0; i < allRegions.length; i += 1) {
      const r = allRegions[i];
      if (r.name === normalized) return r;
    }
    return null;
  }

  function getRegionLabel(code, options) {
    const opts = options || {};
    const withCode = opts.withCode !== false;
    const info = getRegionInfo(code);
    if (!info) return normalizeText(code);
    return withCode ? info.code + ' ' + info.name : info.name;
  }

  function normalizeRegionFromAddress(text) {
    const normalized = normalizeTaiwanVariant(text);
    if (!normalized) return null;

    // 1. 直接含代碼（例如 TW03 / JP24）
    const codeMatch = normalized.toUpperCase().match(/\b(TW(?:0[1-9]|1[0-9]|2[0-2])|JP(?:0[1-9]|[1-3][0-9]|4[0-7])|PE|ES|US)\b/);
    if (codeMatch && ALL_REGIONS_MAP[codeMatch[1]]) {
      return ALL_REGIONS_MAP[codeMatch[1]];
    }

    // 2. 比對台灣 22 縣市全名或前兩字簡稱（例如 新北、台北、高雄）
    for (let i = 0; i < TAIWAN_COUNTIES.length; i += 1) {
      const c = TAIWAN_COUNTIES[i];
      if (normalized.indexOf(c.name) !== -1) return c;
    }
    // 區分「新竹市/縣」「嘉義市/縣」再比對兩字簡稱
    for (let i = 0; i < TAIWAN_COUNTIES.length; i += 1) {
      const c = TAIWAN_COUNTIES[i];
      const shortName = c.name.replace(/[市縣]$/, '');
      if (shortName.length >= 2 && normalized.indexOf(shortName) !== -1) {
        return c;
      }
    }

    // 3. 比對日本 47 都道府縣
    for (let i = 0; i < JAPAN_PREFECTURES.length; i += 1) {
      const p = JAPAN_PREFECTURES[i];
      const shortName = p.name.replace(/[都府縣]$/, '');
      if (normalized.indexOf(p.name) !== -1 || (shortName.length >= 2 && normalized.indexOf(shortName) !== -1)) {
        return p;
      }
    }

    // 4. 國際原種產地
    for (let i = 0; i < INTERNATIONAL_REGIONS.length; i += 1) {
      const intl = INTERNATIONAL_REGIONS[i];
      if (normalized.indexOf(intl.name) !== -1) return intl;
    }

    return null;
  }

  function findStandardVarieties(query, familyCode) {
    const q = normalizeText(query).toLowerCase();
    const fam = familyCode ? normalizeText(familyCode).toUpperCase() : '';
    return STANDARD_VARIETIES.filter(function (v) {
      if (fam && v.familyCode !== fam) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().indexOf(q) !== -1 ||
        v.code.toLowerCase().indexOf(q) !== -1 ||
        v.normalizedCode.toLowerCase().indexOf(q) !== -1 ||
        v.familyName.toLowerCase().indexOf(q) !== -1
      );
    });
  }

  function deriveVarietyCode(varietyName, familyCode) {
    const fam = getFamilyInfo(familyCode);
    const famCode = fam ? fam.code : 'ZZ';
    const rawName = normalizeText(varietyName);
    if (!rawName) return (FAMILIES[famCode] && FAMILIES[famCode].defaultVariety) || 'VA';

    const lower = rawName.toLowerCase();
    const compact = lower.replace(/\s+/g, '');

    // 1. 精準比對 173 標準品種（優先同科屬）
    let exactAny = null;
    for (let i = 0; i < STANDARD_VARIETIES.length; i += 1) {
      const v = STANDARD_VARIETIES[i];
      if (!v.normalizedCode) continue;
      const vCompact = v.name.toLowerCase().replace(/\s+/g, '');
      if (vCompact === compact || v.normalizedCode.toLowerCase() === compact) {
        if (v.familyCode === famCode) return v.normalizedCode;
        if (!exactAny) exactAny = v.normalizedCode;
      }
    }
    if (exactAny) return exactAny;

    // 2. 包含比對標準品種（較長名稱優先，避免短詞誤配）
    let bestPartial = null;
    let bestLen = 0;
    for (let i = 0; i < STANDARD_VARIETIES.length; i += 1) {
      const v = STANDARD_VARIETIES[i];
      if (!v.normalizedCode) continue;
      const vName = v.name.toLowerCase();
      if (vName.length >= 2 && lower.indexOf(vName) !== -1) {
        const bonus = v.familyCode === famCode ? 10 : 0;
        if (vName.length + bonus > bestLen) {
          bestLen = vName.length + bonus;
          bestPartial = v.normalizedCode;
        }
      }
    }
    if (bestPartial) return bestPartial;

    // 3. 實務關鍵字表推導
    for (let i = 0; i < KEYWORD_VARIETY_CODES.length; i += 1) {
      const pair = KEYWORD_VARIETY_CODES[i];
      if (lower.indexOf(pair[0]) !== -1) return pair[1];
    }

    // 4. 若輸入含 2~5 碼英數字，抽取大寫作為簡碼
    const alpha = rawName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (alpha.length >= 2) return alpha.slice(0, 5);

    // 5. 回退至科屬預設簡碼
    return (FAMILIES[famCode] && FAMILIES[famCode].defaultVariety) || 'VA';
  }

  // =========================================================================
  // 7. 官方 14~18 碼長編碼生成與解析引擎
  // =========================================================================

  function formatHarvestYYMM(input) {
    if (input instanceof Date && !isNaN(input.getTime())) {
      const yy = String(input.getFullYear()).slice(-2);
      const mm = String(input.getMonth() + 1).padStart(2, '0');
      return yy + mm;
    }
    const raw = normalizeText(input);
    if (/^\d{4}$/.test(raw)) {
      const m = parseInt(raw.slice(2, 4), 10);
      if (m >= 1 && m <= 12) return raw;
    }
    const ymd = raw.match(/(\d{4})[-/.](\d{1,2})/);
    if (ymd) {
      return ymd[1].slice(-2) + String(parseInt(ymd[2], 10)).padStart(2, '0');
    }
    const ym6 = raw.match(/^(\d{4})(\d{2})$/);
    if (ym6) {
      return ym6[1].slice(-2) + ym6[2];
    }
    const yOnly = raw.match(/^(\d{4})$/);
    if (yOnly) {
      return yOnly[1].slice(-2) + '01';
    }
    const now = new Date();
    return String(now.getFullYear()).slice(-2) + String(now.getMonth() + 1).padStart(2, '0');
  }

  function normalizeSeq(seq, options) {
    const opts = options || {};
    const isTemp = Boolean(opts.isTemp);
    const minDigits = opts.minDigits || 3;
    const raw = normalizeText(seq).toUpperCase();

    if (isTemp) {
      const digits = raw.replace(/^TMP/, '').replace(/\D/g, '') || '1';
      const padded = digits.length >= minDigits ? digits.slice(0, 4) : digits.padStart(minDigits, '0');
      return 'TMP' + padded;
    }

    if (/^TMP\d{3,4}$/.test(raw)) return raw;
    const digits = raw.replace(/\D/g, '') || '1';
    if (digits.length >= minDigits) return digits.slice(0, 4);
    return digits.padStart(minDigits, '0');
  }

  function generateTempReceiptId(harvestDate, seq) {
    const yymm = formatHarvestYYMM(harvestDate);
    const digits = normalizeText(seq).replace(/\D/g, '') || '1';
    return 'TMP-' + yymm + '-' + digits.padStart(3, '0');
  }

  function generateOfficialCode(params) {
    const opts = params || {};
    const fam = getFamilyInfo(opts.familyCode || opts.family) || FAMILIES.ZZ;
    const rawVar = normalizeText(opts.varietyCode).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const varietyCode = (rawVar.length >= 2 && rawVar.length <= 5)
      ? rawVar
      : deriveVarietyCode(opts.varietyName || opts.seedName || '', fam.code);
    const meth = getMethodInfo(opts.methodCode || opts.method || 'S') || FARMING_METHODS.S;
    const reg = getRegionInfo(opts.regionCode || opts.region || 'TW03') || TAIWAN_REGIONS_MAP.TW03;
    const yymm = formatHarvestYYMM(opts.harvestDate || opts.harvestYear);
    const seqPart = normalizeSeq(opts.seq != null ? opts.seq : 1, {
      isTemp: Boolean(opts.isTemp),
      minDigits: opts.seqDigits || 3
    });

    return [fam.code, varietyCode, meth.code, reg.code, yymm, seqPart].join('-');
  }

  function extractCodeFromQrPayload(rawInput) {
    const trimmed = normalizeText(rawInput);
    if (!trimmed) return '';
    if (trimmed.indexOf('SHUMEI-TMP:') === 0) {
      return trimmed.slice('SHUMEI-TMP:'.length).split('|')[0].trim();
    }
    if (trimmed.indexOf('SHUMEI-SEED:') === 0) {
      return trimmed.slice('SHUMEI-SEED:'.length).split('|')[0].trim();
    }
    if (trimmed.indexOf('|') !== -1) {
      return trimmed.split('|')[0].trim();
    }
    return trimmed;
  }

  function parseOfficialCode(rawInput) {
    const raw = normalizeText(rawInput);
    const extracted = extractCodeFromQrPayload(raw);
    const code = extracted.toUpperCase();
    const errors = [];
    const warnings = [];

    if (!code) {
      return { valid: false, errors: ['編碼不可為空'], warnings: [], raw: raw, code: '' };
    }

    const parts = code.split('-');
    if (parts.length !== 6) {
      return {
        valid: false,
        errors: ['編碼須由連字號分隔為 6 個區段 科屬-品種-農法-地區-年月-批號'],
        warnings: [],
        raw: raw,
        code: code
      };
    }

    const familyCode = parts[0];
    const varietyCode = parts[1];
    const methodCode = parts[2];
    const regionCode = parts[3];
    const harvestYYMM = parts[4];
    const seq = parts[5];

    const family = FAMILIES[familyCode] || null;
    if (!/^[A-Z]{2,3}$/.test(familyCode)) {
      errors.push('第 1 段科屬碼須為 2 至 3 碼英文字母');
    } else if (!family) {
      errors.push('未知的官方科屬碼 ' + familyCode);
    }

    if (!/^[A-Z0-9]{2,5}$/.test(varietyCode)) {
      errors.push('第 2 段品種簡碼須為 2 至 5 碼英數');
    }

    const method = FARMING_METHODS[methodCode] || null;
    if (!method) {
      errors.push('第 3 段農法碼須為 S N O C 之一');
    }

    const region = ALL_REGIONS_MAP[regionCode] || null;
    if (!region) {
      errors.push('第 4 段國家地區碼不在官方字典 TW01~TW22 JP01~JP47 PE ES US');
    }

    let harvestDate = '';
    if (!/^\d{4}$/.test(harvestYYMM)) {
      errors.push('第 5 段採種年月須為 4 碼數字 YYMM');
    } else {
      const mm = parseInt(harvestYYMM.slice(2, 4), 10);
      if (mm < 1 || mm > 12) {
        errors.push('第 5 段採種月份須介於 01 至 12');
      } else {
        harvestDate = '20' + harvestYYMM.slice(0, 2) + '-' + harvestYYMM.slice(2, 4);
      }
    }

    const isTemp = /^TMP\d{3,4}$/.test(seq);
    const isOfficialSeq = /^\d{3,4}$/.test(seq);
    if (!isTemp && !isOfficialSeq) {
      errors.push('第 6 段批號流水號須為 3 至 4 碼數字或 TMP 現場暫存碼');
    }

    const matchedVarieties = STANDARD_VARIETIES.filter(function (v) {
      return v.normalizedCode === varietyCode && (!family || v.familyCode === family.code);
    });
    if (matchedVarieties.length === 0) {
      warnings.push('品種簡碼 ' + varietyCode + ' 為自訂或延伸簡碼 未列於 173 標準表');
    }

    const compactLength = parts.join('').length;
    const summaryParts = [];
    if (family) summaryParts.push(family.name);
    if (method) summaryParts.push(method.name);
    if (region) summaryParts.push(region.code + ' ' + region.name);
    if (harvestDate) summaryParts.push(harvestDate);

    return {
      valid: errors.length === 0,
      errors: errors,
      warnings: warnings,
      raw: raw,
      code: code,
      compactLength: compactLength,
      isTemp: isTemp,
      familyCode: familyCode,
      familyName: family ? family.name : '',
      family: family,
      varietyCode: varietyCode,
      matchedVarieties: matchedVarieties,
      methodCode: methodCode,
      methodName: method ? method.name : '',
      method: method,
      regionCode: regionCode,
      regionName: region ? region.name : '',
      region: region,
      country: region ? region.country : '',
      harvestYYMM: harvestYYMM,
      harvestDate: harvestDate,
      seq: seq,
      displaySummary: summaryParts.join(' ｜ ')
    };
  }

  function validateOfficialCode(rawInput) {
    const parsed = parseOfficialCode(rawInput);
    return {
      valid: parsed.valid,
      errors: parsed.errors,
      warnings: parsed.warnings,
      parsed: parsed
    };
  }

  // =========================================================================
  // 8. 方案 B 前端 DOM 下拉選單渲染函式（全面無括號）
  // =========================================================================

  function renderRegionSelectWithOptgroups(selectEl, options) {
    if (!selectEl || typeof document === 'undefined') return null;
    const opts = options || {};
    const includePlaceholder = opts.includePlaceholder !== false;
    const placeholderText = opts.placeholderText || '請選擇採種地區';
    const selectedValue = normalizeText(opts.selectedValue).toUpperCase();
    const showCodePrefix = opts.showCodePrefix !== false;
    const allowedCountries = Array.isArray(opts.countries) && opts.countries.length
      ? opts.countries.map(function (c) { return String(c).toUpperCase(); })
      : null;

    selectEl.innerHTML = '';

    if (includePlaceholder) {
      const ph = document.createElement('option');
      ph.value = '';
      ph.textContent = placeholderText;
      selectEl.appendChild(ph);
    }

    REGION_GROUPS_PLAN_B.forEach(function (group) {
      if (allowedCountries && allowedCountries.indexOf(group.country) === -1) {
        return;
      }
      const optgroup = document.createElement('optgroup');
      optgroup.label = group.label;
      group.regions.forEach(function (item) {
        const opt = document.createElement('option');
        opt.value = item.code;
        opt.textContent = showCodePrefix ? item.code + ' ' + item.name : item.name;
        if (selectedValue && item.code === selectedValue) {
          opt.selected = true;
        }
        optgroup.appendChild(opt);
      });
      selectEl.appendChild(optgroup);
    });

    if (selectedValue) {
      selectEl.value = selectedValue;
    }
    return selectEl;
  }

  function renderFamilySelect(selectEl, options) {
    if (!selectEl || typeof document === 'undefined') return null;
    const opts = options || {};
    const includePlaceholder = Boolean(opts.includePlaceholder);
    const placeholderText = opts.placeholderText || '請選擇植物科屬';
    const selectedValue = normalizeText(opts.selectedValue).toUpperCase();
    const showExamples = Boolean(opts.showExamples);

    selectEl.innerHTML = '';

    if (includePlaceholder) {
      const ph = document.createElement('option');
      ph.value = '';
      ph.textContent = placeholderText;
      selectEl.appendChild(ph);
    }

    const tiers = [
      { label: '核心科屬', list: Object.values(CORE_FAMILIES) },
      { label: '延伸科屬', list: Object.values(EXTENDED_FAMILIES) }
    ];

    tiers.forEach(function (tier) {
      const og = document.createElement('optgroup');
      og.label = tier.label;
      tier.list.forEach(function (fam) {
        const opt = document.createElement('option');
        opt.value = fam.code;
        const preview = showExamples && fam.examples.length
          ? ' ' + fam.examples.slice(0, 3).join('、')
          : '';
        opt.textContent = fam.code + ' ' + fam.name + preview;
        if (selectedValue && fam.code === selectedValue) {
          opt.selected = true;
        }
        og.appendChild(opt);
      });
      selectEl.appendChild(og);
    });

    if (selectedValue) {
      selectEl.value = selectedValue;
    }
    return selectEl;
  }

  function renderMethodSelect(selectEl, options) {
    if (!selectEl || typeof document === 'undefined') return null;
    const opts = options || {};
    const selectedValue = normalizeText(opts.selectedValue || 'S').toUpperCase();
    const includeDescription = Boolean(opts.includeDescription);

    selectEl.innerHTML = '';
    FARMING_METHOD_LIST.forEach(function (m) {
      const opt = document.createElement('option');
      opt.value = m.code;
      opt.textContent = includeDescription
        ? m.code + ' ' + m.name + ' ' + m.description
        : m.code + ' ' + m.name;
      if (m.code === selectedValue) opt.selected = true;
      selectEl.appendChild(opt);
    });

    if (selectedValue) {
      selectEl.value = selectedValue;
    }
    return selectEl;
  }

  return Object.freeze({
    VERSION: VERSION,
    SPEC_TITLE: SPEC_TITLE,
    LAST_UPDATED: LAST_UPDATED,
    CORE_FAMILIES: CORE_FAMILIES,
    EXTENDED_FAMILIES: EXTENDED_FAMILIES,
    FAMILIES: FAMILIES,
    FAMILY_LIST: FAMILY_LIST,
    FARMING_METHODS: FARMING_METHODS,
    FARMING_METHOD_LIST: FARMING_METHOD_LIST,
    COUNTRIES: COUNTRIES,
    TAIWAN_COUNTIES: TAIWAN_COUNTIES,
    TAIWAN_REGIONS_MAP: TAIWAN_REGIONS_MAP,
    JAPAN_PREFECTURES: JAPAN_PREFECTURES,
    JAPAN_REGIONS_MAP: JAPAN_REGIONS_MAP,
    JAPAN_REGIONS_BY_AREA: JAPAN_REGIONS_BY_AREA,
    INTERNATIONAL_REGIONS: INTERNATIONAL_REGIONS,
    REGION_GROUPS_PLAN_B: REGION_GROUPS_PLAN_B,
    ALL_REGIONS_MAP: ALL_REGIONS_MAP,
    STANDARD_VARIETIES: STANDARD_VARIETIES,
    STORAGE_LOCATIONS: STORAGE_LOCATIONS,
    GENERATION_OPTIONS: GENERATION_OPTIONS,
    FIELD_RULES: FIELD_RULES,
    getFamilyInfo: getFamilyInfo,
    getMethodInfo: getMethodInfo,
    getRegionInfo: getRegionInfo,
    getRegionLabel: getRegionLabel,
    normalizeRegionFromAddress: normalizeRegionFromAddress,
    normalizePhone: normalizePhone,
    findStandardVarieties: findStandardVarieties,
    deriveVarietyCode: deriveVarietyCode,
    formatHarvestYYMM: formatHarvestYYMM,
    normalizeSeq: normalizeSeq,
    generateTempReceiptId: generateTempReceiptId,
    generateOfficialCode: generateOfficialCode,
    extractCodeFromQrPayload: extractCodeFromQrPayload,
    parseOfficialCode: parseOfficialCode,
    validateOfficialCode: validateOfficialCode,
    renderRegionSelectWithOptgroups: renderRegionSelectWithOptgroups,
    renderFamilySelect: renderFamilySelect,
    renderMethodSelect: renderMethodSelect
  });
});
