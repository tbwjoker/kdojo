import type {
  CoachHistoryItem,
  JournalEntry,
  NewsItem,
  NewsQuizKind,
  NewsQuizRecentPoint,
  StockPlate,
} from './types';

export interface StockThemeProfile {
  plates: Array<{ name: string; reason: string }>;
  stockReason: string;
}

export const STOCK_THEME_PROFILES: Record<string, StockThemeProfile> = {
  '601127.SH': {
    plates: [
      { name: '华为汽车', reason: '鸿蒙智行新款交付数据超预期，智选车产业链集体发酵' },
      { name: '新能源汽车', reason: '新能源车渗透率创新高，头部车企订单放量' },
    ],
    stockReason: '问界M9/M7周度大定持续超预期，华为智选车核心标的获主力资金抢筹',
  },
  '600418.SH': {
    plates: [
      { name: '华为汽车', reason: '鸿蒙智行新款交付数据超预期，智选车产业链集体发酵' },
      { name: '无人驾驶', reason: '高阶智驾城市NOA加速落地，智能驾驶主线强化' },
    ],
    stockReason: '与华为合作尊界高端品牌工厂进入试产阶段，市场博弈订单增量弹性',
  },
  '603019.SH': {
    plates: [
      { name: 'AI算力', reason: '国内智算中心资本开支提速，国产算力基础设施需求爆发' },
      { name: '信创国产替代', reason: '关键行业软硬件自主可控采购节奏加快' },
    ],
    stockReason: '液冷智算集群中标大型算力枢纽项目，叠加国产算力中军逻辑走强',
  },
  '000977.SZ': {
    plates: [
      { name: 'AI算力', reason: '国内智算中心资本开支提速，国产算力基础设施需求爆发' },
      { name: '液冷服务器', reason: '高功耗AI机柜推动液冷散热渗透率快速提升' },
    ],
    stockReason: '头部互联网云厂商上调全年AI服务器采购指引，公司市占率稳居前列',
  },
  '300308.SZ': {
    plates: [
      { name: 'CPO光模块', reason: '海外云厂商800G/1.6T光模块加单，高速互连景气度上行' },
      { name: 'AI算力', reason: '国内智算中心资本开支提速，国产算力基础设施需求爆发' },
    ],
    stockReason: '1.6T光模块通过北美大客户认证并启动小批量交付，业绩增速超市场预期',
  },
  '688981.SH': {
    plates: [
      { name: '半导体国产替代', reason: '晶圆代工产能利用率逐季改善，设备材料国产化加速' },
      { name: '先进封装', reason: 'AI芯片驱动CoWoS及先进封装扩产需求' },
    ],
    stockReason: '12英寸晶圆产能利用率回升至高位，本土成熟与特色工艺订单饱满',
  },
  '688041.SH': {
    plates: [
      { name: 'AI算力', reason: '国内智算中心资本开支提速，国产算力基础设施需求爆发' },
      { name: '半导体国产替代', reason: '晶圆代工产能利用率逐季改善，设备材料国产化加速' },
    ],
    stockReason: '国产DCU算力芯片完成主流开源大模型深度适配，信创服务器出货提速',
  },
  '002230.SZ': {
    plates: [
      { name: 'AI应用', reason: '多模态大模型商业化落地提速，B端与C端付费转化率提升' },
      { name: '人工智能', reason: '人工智能+行动方案密集催化，行业应用端全面扩散' },
    ],
    stockReason: '星火大模型升级版本在教育与医疗标杆项目规模化中标，现金流边际改善',
  },
  '300418.SZ': {
    plates: [
      { name: 'AI应用', reason: '多模态大模型商业化落地提速，B端与C端付费转化率提升' },
      { name: 'AI多模态', reason: 'AI视频与AI音乐产品海外月活数据强劲，激发应用端炒作' },
    ],
    stockReason: '旗下天工AI搜索与AI短剧应用海外流水超预期，情绪资金打造弹性标的',
  },
  '300059.SZ': {
    plates: [
      { name: '互联网金融', reason: '两市成交额放量突破关键水位，金融科技弹性显著' },
      { name: '券商', reason: '资本市场活跃度提升叠加并购重组预期，大金融领涨' },
    ],
    stockReason: '两市成交额显著放大，作为互联网券商风向标率先放量冲锋带动指数',
  },
  '600030.SH': {
    plates: [
      { name: '券商', reason: '资本市场活跃度提升叠加并购重组预期，大金融领涨' },
      { name: '并购重组', reason: '监管鼓励头部机构通过并购做优做强，行业整合提速' },
    ],
    stockReason: '头部券商资本中介与自营弹性放大，成为大资金进攻核心中军',
  },
  '300750.SZ': {
    plates: [
      { name: '固态电池', reason: '全固态电池中试线密集落地，材料与电芯环节轮动走强' },
      { name: '锂电池', reason: '储能与快充电池排产超预期，产业链盈利拐点显现' },
    ],
    stockReason: '神行超充电池装机份额持续抬升，海外大型储能项目签单放量',
  },
  '002594.SZ': {
    plates: [
      { name: '新能源汽车', reason: '新能源车渗透率创新高，头部车企订单放量' },
      { name: '无人驾驶', reason: '高阶智驾城市NOA加速落地，智能驾驶主线强化' },
    ],
    stockReason: '新一代混动平台月销再创新高，高阶智驾下探主流车型打开估值空间',
  },
  '835185.BJ': {
    plates: [
      { name: '固态电池', reason: '全固态电池中试线密集落地，材料与电芯环节轮动走强' },
      { name: '北交所专精特新', reason: '北证50交投活跃，30cm弹性品种受游资追捧' },
    ],
    stockReason: '硅基负极与固态电解质材料获头部电芯厂批量认证，北交所资金聚焦',
  },
  '002475.SZ': {
    plates: [
      { name: '消费电子', reason: 'AI手机与端侧硬件新品周期开启，果链备货超预期' },
      { name: 'AI终端', reason: '端侧AI算力升级带动声学、散热与精密结构件价值量提升' },
    ],
    stockReason: '大客户AI手机新品备货上修叠加高速铜缆连接器切入AI服务器供应链',
  },
  '000063.SZ': {
    plates: [
      { name: 'AI算力', reason: '国内智算中心资本开支提速，国产算力基础设施需求爆发' },
      { name: '5G通信', reason: '算力网络建设升级，通信设备商估值修复' },
    ],
    stockReason: '运营商算力交换机与自研定海芯片放量，政企业务增速显著回升',
  },
  '600519.SH': {
    plates: [
      { name: '白酒消费', reason: '旺季批价企稳叠加促消费政策预期，权重消费板块回暖' },
      { name: '核心资产', reason: '北向与长线配置资金回流高ROE白马权重' },
    ],
    stockReason: '飞天茅台批价止跌回稳，叠加特别分红预期吸引配置资金回流',
  },
  '000858.SZ': {
    plates: [
      { name: '白酒消费', reason: '旺季批价企稳叠加促消费政策预期，权重消费板块回暖' },
      { name: '核心资产', reason: '北向与长线配置资金回流高ROE白马权重' },
    ],
    stockReason: '渠道库存去化顺利，高端酒动销表现稳健获机构增持',
  },
  '601318.SH': {
    plates: [
      { name: '大金融', reason: '权益市场回暖改善险资投资收益，金融蓝筹共振走强' },
      { name: '高股息', reason: '低利率环境下高分红资产配置价值突出' },
    ],
    stockReason: '寿险新业务价值保持双位数增长，权益弹性与高股息共振',
  },
  '000001.SZ': {
    plates: [
      { name: '大金融', reason: '权益市场回暖改善险资投资收益，金融蓝筹共振走强' },
      { name: '高股息', reason: '低利率环境下高分红资产配置价值突出' },
    ],
    stockReason: '净息差降幅趋缓且零售资产质量企稳，红利资金逢低配置',
  },
};

export function getStockPlates(code: string, revealReasons = true): StockPlate[] {
  const prof = STOCK_THEME_PROFILES[code];
  if (!prof) return [];
  return prof.plates.map((p) => (revealReasons ? { name: p.name, reason: p.reason } : { name: p.name }));
}

export function getStockReason(code: string): string | undefined {
  return STOCK_THEME_PROFILES[code]?.stockReason;
}

// ==================== Realistic Daily CLS Telegraphs ====================

interface TelegraphTemplate {
  dayOffset: -1 | 0; // -1 = prev trading day evening, 0 = current day
  hms: string;
  level: 'A' | 'B' | 'C';
  title: string;
  content: string;
}

const DAILY_TELEGRAPH_POOL: TelegraphTemplate[] = [
  {
    dayOffset: -1,
    hms: '16:12:08',
    level: 'B',
    title: '央行开展7天期逆回购操作 维护月末流动性平稳',
    content: '财联社电，央行今日以固定利率、数量招标方式开展1860亿元7天期逆回购操作，操作利率维持1.50%不变。市场人士指出，季末财政支出发力叠加央行适度呵护，资金面整体保持均衡偏松。',
  },
  {
    dayOffset: -1,
    hms: '17:38:22',
    level: 'A',
    title: '工信部：加快推进算力基础设施高质量发展 提升智算供给比例',
    content: '财联社电，工信部相关负责人在行业会议上表示，将加快构建全国一体化算力网，推动国产智算芯片、液冷服务器及高速光互连技术协同攻关，支持头部企业建设万卡级智算集群。',
  },
  {
    dayOffset: -1,
    hms: '19:05:41',
    level: 'B',
    title: '乘联会：本月新能源乘用车零售渗透率有望突破53%',
    content: '财联社电，乘联会最新周度调研显示，受置换补贴政策延续及高阶智驾新车密集交付拉动，新能源车终端客流保持高位，自主品牌高端智能车型订单环比增长显著。',
  },
  {
    dayOffset: -1,
    hms: '20:42:15',
    level: 'C',
    title: '波罗的海干散货运价指数小幅回调1.2%',
    content: '财联社电，波罗的海干散货运价指数下跌1.2%，报1648点。其中海岬型船运价指数回落1.8%，铁矿石短期发运节奏略有放缓。',
  },
  {
    dayOffset: -1,
    hms: '21:55:03',
    level: 'B',
    title: '美债10年期收益率回落至4.18% 科技股盘前走强',
    content: '财联社电，美国最新公布的初请失业金人数略高于市场预期，10年期美债收益率下行5个基点至4.18%，纳斯达克100期货盘前涨幅扩大至0.7%。',
  },
  {
    dayOffset: 0,
    hms: '07:45:19',
    level: 'A',
    title: '早间财联社焦点：海外云厂商上调AI资本开支 800G/1.6T光模块订单能见度延伸',
    content: '财联社电，据产业链最新纪要，北美头部云厂商明年AI基础设施资本开支指引再度上调15%以上，高速光模块与液冷机柜供应链排产已排至明年二季度。',
  },
  {
    dayOffset: 0,
    hms: '08:22:30',
    level: 'B',
    title: '固态电池产业联盟发布最新测试标准 多家材料厂送样进入中试验证',
    content: '财联社电，国内全固态电池产学研协同平台发布新一批安全与循环测试规范，硫化物电解质与硅碳负极环节多家企业已启动中试线扩产。',
  },
  {
    dayOffset: 0,
    hms: '09:12:44',
    level: 'C',
    title: '两市融资余额较前一交易日增加42.6亿元',
    content: '财联社电，截至昨日收盘，上交所与深交所两融余额合计增加42.6亿元，其中电子、计算机与汽车板块获融资净买入居前。',
  },
  {
    dayOffset: 0,
    hms: '09:33:12',
    level: 'B',
    title: 'AI算力板块开盘活跃 中科曙光、浪潮信息双双高开放量',
    content: '财联社电，开盘前5分钟AI算力与液冷服务器概念走强，中科曙光、浪潮信息、中际旭创等核心容量股成交迅速放大，板块净流入超12亿元。',
  },
  {
    dayOffset: 0,
    hms: '09:46:28',
    level: 'A',
    title: '华为汽车概念盘中快速拉升 赛力斯与江淮汽车成交额居前',
    content: '财联社电，鸿蒙智行渠道最新周度大定数据出炉超市场预期，华为汽车产业链盘中异动拉升，赛力斯率先放量冲击高位，江淮汽车及汽配跟风股同步走强。',
  },
  {
    dayOffset: 0,
    hms: '10:08:51',
    level: 'C',
    title: '农业农村部：本周全国生猪平均价格环比微降0.4%',
    content: '财联社电，据农业农村部监测，本周全国农产品批发市场猪肉平均价格环比微降0.4%，二次育肥出栏节奏总体平稳。',
  },
  {
    dayOffset: 0,
    hms: '10:24:17',
    level: 'B',
    title: '半导体国产替代概念震荡走高 中芯国际、海光信息获主力资金回流',
    content: '财联社电，盘中半导体设备与国产算力芯片板块持续走强，机构席位与北向资金同步回流晶圆代工及DCU芯片方向。',
  },
  {
    dayOffset: 0,
    hms: '10:52:09',
    level: 'B',
    title: '开盘一个半小时沪深两市成交额突破7200亿元 较昨日同期放量14%',
    content: '财联社电，早盘市场交投明显活跃，沪深两市成交额较昨日同一时段放大逾900亿元，互联网金融与券商板块同步脉冲。',
  },
  {
    dayOffset: 0,
    hms: '11:25:33',
    level: 'C',
    title: '现货黄金窄幅震荡 市场静待晚间海外通胀数据',
    content: '财联社电，伦敦现货黄金日内波动收窄，徘徊于2640美元/盎司附近，贵金属板块整体表现平淡。',
  },
  {
    dayOffset: 0,
    hms: '12:18:05',
    level: 'B',
    title: '午间快评：主线题材承接良好 昨日涨停个股早盘溢价转正',
    content: '财联社电，早盘连板股分歧后迅速回流修复，高标核心品种承接稳健，炸板率较昨日明显回落，午后关注量能能否维持及金融权重动向。',
  },
  {
    dayOffset: 0,
    hms: '13:16:40',
    level: 'A',
    title: '午后券商与互联网金融板块异动 东方财富成交额突破百亿',
    content: '财联社电，午后开盘资金回流大金融，东方财富直线拉升带动中信证券等头部券商走高，创业板指涨幅迅速扩大。',
  },
  {
    dayOffset: 0,
    hms: '13:48:11',
    level: 'B',
    title: 'AI应用端午后扩散 科大讯飞、昆仑万维多模态产品数据受关注',
    content: '财联社电，随着算力核心稳步上行，资金向AI应用与端侧硬件高低切换，教育医疗大模型及海外多模态应用方向多股走强。',
  },
  {
    dayOffset: 0,
    hms: '14:22:54',
    level: 'B',
    title: '尾盘高位股出现部分兑现 分歧加大下核心龙头仍封单稳固',
    content: '财联社电，14:20后部分后排跟风股炸板回落，但主线前排核心品种封单量保持稳定，市场呈现明显的去弱留强结构。',
  },
  {
    dayOffset: 0,
    hms: '15:10:02',
    level: 'B',
    title: '收盘综述：两市成交放量 涨停梯队完整 科技与汽车双主线领涨',
    content: '财联社电，截至收盘，A股主要指数全线收红，AI算力、华为汽车与半导体产业链领涨两市，短线赚钱效应延续。',
  },
];

export function generateTelegraphsForDay(prevDate: string, curDate: string, seedHash: number): NewsItem[] {
  return DAILY_TELEGRAPH_POOL.map((tpl, idx) => {
    const d = tpl.dayOffset === -1 ? prevDate : curDate;
    // Slight deterministic minute shift per trading day for natural feel (kept within safe window)
    const [hh, mm, ss] = tpl.hms.split(':').map(Number);
    const shift = ((seedHash + idx * 7) % 5) - 2; // -2..+2 min
    let totalMin = hh * 60 + mm + shift;
    if (tpl.dayOffset === -1) totalMin = Math.max(15 * 60 + 5, Math.min(23 * 60 + 50, totalMin));
    else if (hh < 9) totalMin = Math.max(7 * 60, Math.min(9 * 60 + 20, totalMin));
    else if (hh < 12) totalMin = Math.max(9 * 60 + 31, Math.min(11 * 60 + 28, totalMin));
    else if (hh === 12) totalMin = Math.max(12 * 60 + 2, Math.min(12 * 60 + 55, totalMin));
    else totalMin = Math.max(13 * 60 + 3, Math.min(15 * 60 + 25, totalMin));

    const nhh = String(Math.floor(totalMin / 60)).padStart(2, '0');
    const nmm = String(totalMin % 60).padStart(2, '0');
    const nss = String(ss).padStart(2, '0');
    return {
      id: `${curDate.replace(/-/g, '')}${String(idx + 1).padStart(2, '0')}`,
      time: `${d} ${nhh}:${nmm}:${nss}`,
      title: tpl.title,
      content: tpl.content,
      level: tpl.level,
    };
  });
}

// ==================== Curated News Discrimination Quiz Bank ====================

export interface NewsQuizScenario {
  id: string;
  kind: Exclude<NewsQuizKind, 'any'>;
  code: string;
  name: string;
  dayOffsetFromEnd: number; // offsets into tradingDays (inside minute range)
  actualPct: number;
  catalystMinute: string; // HH:MM when major intraday inflection happens
  reason: string;
  plates: StockPlate[];
  items: Array<{
    key: string;
    dayOffset: -1 | 0;
    hms: string;
    level: 'A' | 'B' | 'C';
    title: string;
    content: string;
    isCatalyst: boolean;
  }>;
}

export const NEWS_QUIZ_SCENARIOS: NewsQuizScenario[] = [
  {
    id: 'nq-sls-huawei',
    kind: 'surge',
    code: '601127.SH',
    name: '赛力斯',
    dayOffsetFromEnd: 18,
    actualPct: 10.0,
    catalystMinute: '09:46',
    reason: '鸿蒙智行问界M9单周大定突破新高，叠加赛力斯超级工厂产能爬坡消息催化，早盘放量封板',
    plates: [
      { name: '华为汽车', reason: '问界系列周度大定创季度新高，智选车产业链集体走强' },
      { name: '新能源汽车', reason: '高端新能源车型订单超预期，龙头整车估值修复' },
    ],
    items: [
      {
        key: 'c1',
        dayOffset: 0,
        hms: '09:45:12',
        level: 'A',
        title: '鸿蒙智行周度大定数据出炉：问界M9单周新增大定超6200台 创季度新高',
        content: '财联社电，据终端渠道最新统计，上周鸿蒙智行全系新增大定突破1.4万台，其中50万元级旗舰车型问界M9单周大定超6200台，创近三个月新高，赛力斯两江与龙兴工厂已开启双班满负荷排产。',
        isCatalyst: true,
      },
      {
        key: 'c2',
        dayOffset: -1,
        hms: '20:14:35',
        level: 'B',
        title: '赛力斯公告：拟追加投入高端智能电动平台研发 深化与华为车BU联合生态',
        content: '财联社电，赛力斯晚间披露投资者关系记录，明确下半年将围绕ADS高阶智驾与增程5.0平台加快车型迭代，单车毛利率有望维持行业领先水平。',
        isCatalyst: true,
      },
      {
        key: 'd1',
        dayOffset: -1,
        hms: '16:28:10',
        level: 'B',
        title: '央行公开市场开展1420亿元7天期逆回购 中标利率1.50%',
        content: '财联社电，央行今日开展1420亿元7天期逆回购操作，因今日有980亿元逆回购到期，实现净投放440亿元，银行间DR007利率小幅下行2bp。',
        isCatalyst: false,
      },
      {
        key: 'd2',
        dayOffset: -1,
        hms: '18:05:44',
        level: 'B',
        title: '国家能源局：截至上月底全国风电光伏累计装机容量同比增长24%',
        content: '财联社电，国家能源局发布最新电力工业统计数据，新能源装机维持高增速，电网消纳与特高压外送通道建设需求持续提升。',
        isCatalyst: false,
      },
      {
        key: 'd3',
        dayOffset: -1,
        hms: '22:18:02',
        level: 'A',
        title: '国际原油期货收跌2.1% 市场担忧海外炼厂开工率季节性回落',
        content: '财联社电，WTI原油主力合约收跌2.1%报69.4美元/桶，布伦特原油跌1.9%，机构指出欧美成品油库存回升短期压制油价表现。',
        isCatalyst: false,
      },
      {
        key: 'd4',
        dayOffset: 0,
        hms: '08:10:29',
        level: 'B',
        title: '民航局：暑运以来国内航线日均客运量较去年同期增长11.3%',
        content: '财联社电，民航局最新数据显示，旅游出行需求保持旺盛，主要枢纽机场国际航线恢复率升至86%，航空票价保持平稳。',
        isCatalyst: false,
      },
      {
        key: 'd5',
        dayOffset: 0,
        hms: '09:18:55',
        level: 'B',
        title: '国内期货开盘：沪铜涨逾1.2% 铁矿石、焦煤小幅走弱',
        content: '财联社电，国内商品期货早盘分化，有色金属受伦铜隔夜反弹带动高开，黑色系受钢厂检修预期影响承压震荡。',
        isCatalyst: false,
      },
      {
        key: 'd6',
        dayOffset: 0,
        hms: '10:32:18',
        level: 'A',
        title: '医药生物板块盘中异动 创新药出海BD交易频现',
        content: '财联社电，多家国内生物制药企业近期与海外跨国药企达成ADC管线授权合作，早盘创新药与CXO指数小幅拉升。',
        isCatalyst: false,
      },
      {
        key: 'd7',
        dayOffset: 0,
        hms: '13:14:09',
        level: 'B',
        title: '农业农村部：本周全国蔬菜批发均价环比回落1.8%',
        content: '财联社电，随着主产区天气转好，秋季露地蔬菜上市量增加，叶菜类批发价格较上周小幅回调，总体供应充足。',
        isCatalyst: false,
      },
      {
        key: 'd8',
        dayOffset: 0,
        hms: '14:06:40',
        level: 'C',
        title: '上海出口集装箱运价指数（SCFI）美西航线运价周环比持平',
        content: '财联社电，最新航运周报显示，欧美主干航线舱位利用率维持在90%左右，船东涨价函落地情况仍待观察。',
        isCatalyst: false,
      },
    ],
  },
  {
    id: 'nq-zjxc-cpo',
    kind: 'surge',
    code: '300308.SZ',
    name: '中际旭创',
    dayOffsetFromEnd: 24,
    actualPct: 14.82,
    catalystMinute: '09:34',
    reason: '海外云巨头大幅上调明年AI算力资本开支，1.6T光模块供应链加单超预期，开盘后放量冲高大涨近15%',
    plates: [
      { name: 'CPO光模块', reason: '海外云厂商上调AI资本开支指引，800G/1.6T高速光模块订单爆发' },
      { name: 'AI算力', reason: '海外算力映射情绪回暖，核心业绩票领涨创业板' },
    ],
    items: [
      {
        key: 'c1',
        dayOffset: 0,
        hms: '07:52:16',
        level: 'A',
        title: '北美头部云厂商季报超预期 宣布将明年AI数据中心资本开支指引上调至850亿美元',
        content: '财联社电，北美云巨头在业绩电话会上大幅上调资本开支预期，并明确指出下一代AI集群将加速导入800G与1.6T高速光模块，光互连供应链订单能见度已延伸至明年下半年。',
        isCatalyst: true,
      },
      {
        key: 'c2',
        dayOffset: 0,
        hms: '09:38:04',
        level: 'A',
        title: '产业链调研：中际旭创1.6T硅光模块已获大客户批量订单 Q4出货占比显著抬升',
        content: '财联社电，据券商最新通信产业链草根调研，中际旭创泰国工厂高端光模块产能爬坡顺利，1.6T产品良率优于同行，毛利率有望进一步增厚。',
        isCatalyst: true,
      },
      {
        key: 'd1',
        dayOffset: -1,
        hms: '16:45:11',
        level: 'B',
        title: '住建部：持续推进城市更新与老旧小区改造 扩大专项债支持范围',
        content: '财联社电，住建部在新闻发布会上表示，将继续加大保障性住房与城市地下管网更新改造力度，稳步释放基建实物工作量。',
        isCatalyst: false,
      },
      {
        key: 'd2',
        dayOffset: -1,
        hms: '19:22:30',
        level: 'B',
        title: '白酒行业协会：中秋国庆后高端酒渠道库存环比下降约6%',
        content: '财联社电，行业协会调研报告指出，名酒企控货稳价策略初见成效，核心单品终端动销韧性好于二三线品牌。',
        isCatalyst: false,
      },
      {
        key: 'd3',
        dayOffset: -1,
        hms: '21:10:08',
        level: 'C',
        title: '欧洲央行官员：通胀正稳步向2%目标回落 后续降息节奏视数据而定',
        content: '财联社电，欧洲央行管委发表讲话称，欧元区服务业通胀粘性略有缓和，政策利率路径将保持逐次会议评估。',
        isCatalyst: false,
      },
      {
        key: 'd4',
        dayOffset: 0,
        hms: '08:35:42',
        level: 'B',
        title: '海关总署：前10月我国纺织服装及机电产品出口保持正增长',
        content: '财联社电，海关最新统计显示，外贸韧性凸显，对东盟及拉美等新兴市场出口增速显著快于整体水平。',
        isCatalyst: false,
      },
      {
        key: 'd5',
        dayOffset: 0,
        hms: '10:15:27',
        level: 'B',
        title: '煤炭板块早盘小幅回暖 秦皇岛5500大卡动力煤报价微涨3元/吨',
        content: '财联社电，迎峰度冬电厂日耗逐步攀升，港口高热值动力煤询盘略有好转，高股息煤炭股小幅反弹。',
        isCatalyst: false,
      },
      {
        key: 'd6',
        dayOffset: 0,
        hms: '11:08:19',
        level: 'C',
        title: '国家邮政局：本月快递业务量日均突破5.2亿件',
        content: '财联社电，电商大促预售带动快递件量攀升，行业单票价格降幅趋缓，头部快递企业盈利预期平稳。',
        isCatalyst: false,
      },
      {
        key: 'd7',
        dayOffset: 0,
        hms: '13:30:52',
        level: 'B',
        title: '猪肉股午后震荡走弱 机构称四季度生猪出栏体重偏高压制猪价',
        content: '财联社电，期货市场生猪主力合约午后跌逾1.5%，养殖板块跟随小幅回调。',
        isCatalyst: false,
      },
      {
        key: 'd8',
        dayOffset: 0,
        hms: '14:25:13',
        level: 'C',
        title: '财政部发行30年期超长期特别国债 认购倍数达3.8倍',
        content: '财联社电，今日新发行的超长期特别国债招标结果出炉，机构配置需求依然旺盛，二级市场长债收益率窄幅波动。',
        isCatalyst: false,
      },
    ],
  },
  {
    id: 'nq-zksg-compute',
    kind: 'surge',
    code: '603019.SH',
    name: '中科曙光',
    dayOffsetFromEnd: 12,
    actualPct: 10.01,
    catalystMinute: '10:16',
    reason: '盘中突发六部门联合印发国产智算中心建设指南，液冷与国产算力服务器中军直线拉板',
    plates: [
      { name: 'AI算力', reason: '六部门发文要求新建智算中心国产算力占比大幅提升' },
      { name: '信创国产替代', reason: '国产服务器与算力集群招标提速' },
    ],
    items: [
      {
        key: 'c1',
        dayOffset: 0,
        hms: '10:14:22',
        level: 'A',
        title: '重磅！六部门联合印发《国家智算中心高质量发展指引》：新建算力枢纽国产芯片与液冷占比不低于60%',
        content: '财联社电，发改委、工信部等六部门联合发文，要求加快全国一体化智算网络建设，明确大型智算中心PUE须低于1.2并大幅提升国产算力服务器与浸没式液冷采购比例。',
        isCatalyst: true,
      },
      {
        key: 'd1',
        dayOffset: -1,
        hms: '17:02:15',
        level: 'B',
        title: '生态环境部：今年年底前完成水泥、电解铝行业碳市场扩围准备',
        content: '财联社电，生态环境部表示将稳妥推进全国碳排放权交易市场行业扩围，引导高耗能行业加快节能降碳改造。',
        isCatalyst: false,
      },
      {
        key: 'd2',
        dayOffset: -1,
        hms: '19:48:33',
        level: 'B',
        title: '文旅部：免签政策红利持续释放 入境游订单同比翻倍',
        content: '财联社电，随着多国单方面免签与过境免签政策扩容，核心旅游城市入境游客接待量与酒店入住率均出现明显改善。',
        isCatalyst: false,
      },
      {
        key: 'd3',
        dayOffset: -1,
        hms: '21:30:11',
        level: 'B',
        title: 'COMEX白银期货大涨2.6% 工业属性与避险需求共振',
        content: '财联社电，隔夜贵金属市场偏强运行，白银跑赢黄金，光伏银浆补库预期叠加美元指数回落提供支撑。',
        isCatalyst: false,
      },
      {
        key: 'd4',
        dayOffset: 0,
        hms: '08:05:49',
        level: 'C',
        title: '上交所：本周新增2家硬科技企业IPO申报获受理',
        content: '财联社电，科创板IPO受理节奏保持常态化审慎推进，审核重点聚焦研发投入与关键核心技术突破。',
        isCatalyst: false,
      },
      {
        key: 'd5',
        dayOffset: 0,
        hms: '09:20:05',
        level: 'B',
        title: '人民币兑美元中间价上调84个基点 报7.1240',
        content: '财联社电，外汇交易中心公布今日人民币中间价较上一交易日小幅调升，离岸人民币早盘窄幅震荡。',
        isCatalyst: false,
      },
      {
        key: 'd6',
        dayOffset: 0,
        hms: '09:50:18',
        level: 'B',
        title: '光伏硅料周度成交清淡 行业自律减产协议持续推进',
        content: '财联社电，硅业分会数据显示本周多晶硅报价持平，下游电池片排产平稳，市场观望库存消化进度。',
        isCatalyst: false,
      },
      {
        key: 'd7',
        dayOffset: 0,
        hms: '11:15:30',
        level: 'C',
        title: '中国钢铁工业协会：重点统计钢企粗钢日产环比微降1.1%',
        content: '财联社电，钢协最新旬报显示，钢厂盈利分化背景下控产意愿增强，钢材社会库存延续去化。',
        isCatalyst: false,
      },
      {
        key: 'd8',
        dayOffset: 0,
        hms: '13:42:07',
        level: 'B',
        title: '家电以旧换新补贴带动空调、冰箱线上零售额同比增长18%',
        content: '财联社电，奥维云网周度监测数据显示，一级能效白电产品占比显著提升，龙头家电厂商均价保持坚挺。',
        isCatalyst: false,
      },
      {
        key: 'd9',
        dayOffset: 0,
        hms: '14:35:29',
        level: 'C',
        title: '北交所两融余额小幅增加0.8亿元 市场交投平稳',
        content: '财联社电，北证50指数午后窄幅震荡，资金以局部轮动为主。',
        isCatalyst: false,
      },
    ],
  },
  {
    id: 'nq-klww-plunge',
    kind: 'plunge',
    code: '300418.SZ',
    name: '昆仑万维',
    dayOffsetFromEnd: 15,
    actualPct: -11.45,
    catalystMinute: '09:32',
    reason: '大股东减持计划叠加季度研发投入高企致净利润亏损扩大，早盘大幅低开后承接乏力放量下挫逾11%',
    plates: [
      { name: 'AI应用', reason: '业绩期高估值AI应用标的面临盈利兑现检验，资金风险偏好收缩' },
    ],
    items: [
      {
        key: 'c1',
        dayOffset: -1,
        hms: '19:35:18',
        level: 'A',
        title: '昆仑万维：前三季度净利润同比转亏 研发投入大幅增加且海外AI商业化尚处培育期',
        content: '财联社电，昆仑万维晚间发布业绩快报，报告期因持续加大自研大模型算力租赁与海外获客投放，归母净利润同比由盈转亏，亏损幅度高于此前卖方一致预期。',
        isCatalyst: true,
      },
      {
        key: 'c2',
        dayOffset: -1,
        hms: '20:08:42',
        level: 'A',
        title: '昆仑万维公告：持股5%以上股东因资金需求拟减持不超过2%公司股份',
        content: '财联社电，公司同日披露股东减持预披露公告，计划在未来3个月内通过集中竞价及大宗交易方式减持合计不超过总股本2%的股份。',
        isCatalyst: true,
      },
      {
        key: 'd1',
        dayOffset: -1,
        hms: '16:18:05',
        level: 'B',
        title: '国家铁路局：前10月全国铁路完成固定资产投资同比增长10.5%',
        content: '财联社电，铁路基建保持较高景气度，高铁动车组高级修与信号系统更新周期带动轨交装备需求增长。',
        isCatalyst: false,
      },
      {
        key: 'd2',
        dayOffset: -1,
        hms: '18:22:19',
        level: 'B',
        title: '央行：引导金融机构加大对绿色转型和制造业中长期贷款支持',
        content: '财联社电，央行发布金融支持实体经济指导意见，强调保持信贷总量合理增长并优化信贷投放结构。',
        isCatalyst: false,
      },
      {
        key: 'd3',
        dayOffset: 0,
        hms: '07:58:14',
        level: 'B',
        title: '国际铜价隔夜反弹 机构称全球显性库存低位提供底部支撑',
        content: '财联社电，LME三个月期铜收涨1.1%，智利部分矿山品位下滑引发市场对中期供应偏紧的担忧。',
        isCatalyst: false,
      },
      {
        key: 'd4',
        dayOffset: 0,
        hms: '09:15:30',
        level: 'C',
        title: '上海银行间同业拆放利率（Shibor）隔夜品种小幅下行3.2bp',
        content: '财联社电，跨月结束后银行间流动性迅速转松，短端资金价格回落至政策利率下方。',
        isCatalyst: false,
      },
      {
        key: 'd5',
        dayOffset: 0,
        hms: '10:05:44',
        level: 'B',
        title: '港口航运板块早盘小幅走高 吞吐量数据维持稳健增长',
        content: '财联社电，交通运输部月度数据显示，全国主要沿海港口集装箱吞吐量同比增长7.8%，高股息港口标的走势平稳。',
        isCatalyst: false,
      },
      {
        key: 'd6',
        dayOffset: 0,
        hms: '11:12:09',
        level: 'C',
        title: '国内碳酸锂现货均价较昨日持平 报7.55万元/吨',
        content: '财联社电，上海钢联数据显示电池级碳酸锂报价暂稳，锂盐厂挺价意愿与下游按需采购博弈持续。',
        isCatalyst: false,
      },
      {
        key: 'd7',
        dayOffset: 0,
        hms: '13:20:51',
        level: 'B',
        title: '电力板块午后走强 水电与核电等防御品种获红利资金青睐',
        content: '财联社电，市场风格偏向防御，公用事业板块整体跑赢大盘，长江电力等权重股逆势翻红。',
        isCatalyst: false,
      },
      {
        key: 'd8',
        dayOffset: 0,
        hms: '14:18:36',
        level: 'C',
        title: '民航夏秋航季换季临近 国际宽体机利用率持续提升',
        content: '财联社电，各大航司陆续发布新航季时刻表，洲际及东南亚热点航线加密明显。',
        isCatalyst: false,
      },
    ],
  },
  {
    id: 'nq-lxjm-plunge',
    kind: 'plunge',
    code: '002475.SZ',
    name: '立讯精密',
    dayOffsetFromEnd: 29,
    actualPct: -8.64,
    catalystMinute: '10:28',
    reason: '盘中海外传出大客户下调新机备货订单及关税扰动传闻，消费电子果链集体跳水大跌逾8%',
    plates: [
      { name: '消费电子', reason: '海外大客户手机备货下修传闻叠加关税担忧，果链承压急跌' },
    ],
    items: [
      {
        key: 'c1',
        dayOffset: 0,
        hms: '10:26:15',
        level: 'A',
        title: '知名供应链分析师最新报告：海外手机大客户削减下季度主力机型备货订单约1000万部',
        content: '财联社电，最新供应链追踪报告指出，受AI功能分批推送节奏慢于预期影响，海外消费电子大客户已通知亚洲核心组装与精密结构件供应商下调未来两个季度备货计划，果链核心标的下行风险升温。',
        isCatalyst: true,
      },
      {
        key: 'c2',
        dayOffset: 0,
        hms: '10:34:48',
        level: 'A',
        title: '海外贸易摩擦预期升温 消费电子出口链盘中集体跳水',
        content: '财联社电，受新一轮电子产品进口关税讨论消息发酵影响，盘中消费电子与果链组装板块遭遇大单集中抛压，立讯精密等权重股放量下挫。',
        isCatalyst: true,
      },
      {
        key: 'd1',
        dayOffset: -1,
        hms: '16:50:12',
        level: 'B',
        title: '水利部：今年以来全国落实水利建设投资创历史同期新高',
        content: '财联社电，重大引调水与防洪排涝工程加速开工，水利基建板块订单能见度提升。',
        isCatalyst: false,
      },
      {
        key: 'd2',
        dayOffset: -1,
        hms: '19:12:40',
        level: 'C',
        title: '中国黄金协会：金饰消费承压但金条及金币投资需求大增',
        content: '财联社电，高金价背景下消费者偏好转向投资属性更强的实物金条，品牌金店同店销售结构分化。',
        isCatalyst: false,
      },
      {
        key: 'd3',
        dayOffset: -1,
        hms: '22:05:19',
        level: 'B',
        title: 'EIA美国原油库存意外减少340万桶 国际油价小幅反弹',
        content: '财联社电，美国能源信息署公布周度库存数据降幅大于预期，WTI原油短线反弹1.3%。',
        isCatalyst: false,
      },
      {
        key: 'd4',
        dayOffset: 0,
        hms: '08:15:22',
        level: 'B',
        title: '商务部：持续深化服务业扩大开放试点 支持跨境电商海外仓建设',
        content: '财联社电，政策将继续优化跨境物流通关便利度，支持品牌出海企业提升本地化履约能力。',
        isCatalyst: false,
      },
      {
        key: 'd5',
        dayOffset: 0,
        hms: '09:36:10',
        level: 'B',
        title: '银行板块早盘震荡走高 国有大行股息率优势获险资配置',
        content: '财联社电，高股息红利方向早盘表现稳健，工农中建四大行悉数翻红。',
        isCatalyst: false,
      },
      {
        key: 'd6',
        dayOffset: 0,
        hms: '11:20:04',
        level: 'C',
        title: '全国碳市场碳排放配额收盘价报98.5元/吨 成交温和',
        content: '财联社电，重点排放单位履约期临近，碳配额价格维持在百元关口下方震荡。',
        isCatalyst: false,
      },
      {
        key: 'd7',
        dayOffset: 0,
        hms: '13:35:41',
        level: 'B',
        title: '化肥化工行业进入冬储备肥阶段 尿素现货价格企稳回升',
        content: '财联社电，受淡储采购启动与气头装置季节性检修预期影响，农化板块午后小幅反弹。',
        isCatalyst: false,
      },
      {
        key: 'd8',
        dayOffset: 0,
        hms: '14:40:16',
        level: 'C',
        title: '中国汽车流通协会：上月二手车交易量环比增长4.2%',
        content: '财联社电，置换政策带动二手车车源流通加快，市场整体供需格局趋于平衡。',
        isCatalyst: false,
      },
    ],
  },
  {
    id: 'nq-dfcf-broker',
    kind: 'surge',
    code: '300059.SZ',
    name: '东方财富',
    dayOffsetFromEnd: 8,
    actualPct: 12.68,
    catalystMinute: '13:08',
    reason: '午间监管释放深化资本市场改革及互换便利落地提速信号，午后券商互金爆量冲锋',
    plates: [
      { name: '互联网金融', reason: '两市成交放量叠加政策催化，互金弹性中军领涨' },
      { name: '券商', reason: '资本市场活跃度提升与并购重组逻辑共振' },
    ],
    items: [
      {
        key: 'c1',
        dayOffset: 0,
        hms: '12:52:10',
        level: 'A',
        title: '重磅！央行与证监会联合推进证券基金保险互换便利二期落地 鼓励中长期资金入市',
        content: '财联社电，有关部门午间发布最新进展，互换便利操作规模扩容并优化质押率安排，同时支持头部券商与互联网财富管理平台提升资本使用效率，活跃资本市场政策持续加码。',
        isCatalyst: true,
      },
      {
        key: 'c2',
        dayOffset: 0,
        hms: '13:10:05',
        level: 'A',
        title: '沪深两市午后快速放量 东方财富单日成交额率先突破180亿元',
        content: '财联社电，午后开盘资金加速涌入大金融，东方财富直线拉升超10%，带动证券与金融科技板块集体走强，市场做多情绪迅速升温。',
        isCatalyst: true,
      },
      {
        key: 'd1',
        dayOffset: -1,
        hms: '16:30:22',
        level: 'B',
        title: '工信部发布最新一批新能源汽车免征购置税目录',
        content: '财联社电，多款自主与合资纯电及插混新车型入选免税目录，年底新车供给进一步丰富。',
        isCatalyst: false,
      },
      {
        key: 'd2',
        dayOffset: -1,
        hms: '18:40:15',
        level: 'C',
        title: '国际糖价小幅回落 巴西中南部产区压榨进度快于去年同期',
        content: '财联社电，ICE原糖期货收跌1.4%，主产区天气干燥利于甘蔗收割。',
        isCatalyst: false,
      },
      {
        key: 'd3',
        dayOffset: -1,
        hms: '21:18:47',
        level: 'B',
        title: '美联储纪要：多数官员支持循序渐进调整利率路径',
        content: '财联社电，最新会议纪要显示委员们对就业市场降温与通胀放缓的平衡仍持谨慎态度，美元指数波动不大。',
        isCatalyst: false,
      },
      {
        key: 'd4',
        dayOffset: 0,
        hms: '08:25:11',
        level: 'B',
        title: '国家医保局：新一轮国家集采坚持稳临床、保质量、防围标原则',
        content: '财联社电，医药行业集采规则进一步精细化，仿制药价格降幅预期趋于温和。',
        isCatalyst: false,
      },
      {
        key: 'd5',
        dayOffset: 0,
        hms: '09:42:33',
        level: 'C',
        title: '造纸行业多地纸厂发布白卡纸提价函 幅度约100元/吨',
        content: '财联社电，木浆成本支撑叠加大促包装需求，头部纸企尝试提价修复毛利率。',
        isCatalyst: false,
      },
      {
        key: 'd6',
        dayOffset: 0,
        hms: '10:35:08',
        level: 'B',
        title: '风电海风项目招标量回暖 江苏与广东深远海推进提速',
        content: '财联社电，机构统计本月海上风电核准与招标规模环比提升，海缆环节订单弹性受关注。',
        isCatalyst: false,
      },
      {
        key: 'd7',
        dayOffset: 0,
        hms: '11:22:50',
        level: 'C',
        title: '国内豆粕现货报价小幅下跌 港口大豆库存处于偏高水平',
        content: '财联社电，油厂开机率维持高位，下游饲料企业以随采随用为主。',
        isCatalyst: false,
      },
      {
        key: 'd8',
        dayOffset: 0,
        hms: '14:28:14',
        level: 'B',
        title: '民爆与工程机械出口东南亚订单保持两位数增长',
        content: '财联社电，一带一路沿线基建与矿山开采需求强劲，国产挖掘机出海份额继续扩大。',
        isCatalyst: false,
      },
    ],
  },
  {
    id: 'nq-btr-solid',
    kind: 'surge',
    code: '835185.BJ',
    name: '贝特瑞',
    dayOffsetFromEnd: 21,
    actualPct: 16.4,
    catalystMinute: '10:05',
    reason: '全固态电池硅碳负极及固态电解质送样突破消息催化，叠加北证资金高弹性抱团大涨逾16%',
    plates: [
      { name: '固态电池', reason: '全固态电池材料环节送样与量产时间表明确，核心材料股领涨' },
      { name: '北交所专精特新', reason: '北证弹性资金集中进攻固态电池龙头' },
    ],
    items: [
      {
        key: 'c1',
        dayOffset: 0,
        hms: '10:02:18',
        level: 'A',
        title: '全固态电池产业化提速：贝特瑞新一代CVD硅碳负极与氧化物固态电解质获多家头部电芯厂导入验证',
        content: '财联社电，据锂电材料行业大会消息，贝特瑞最新一代高首效硅基负极及固态电解质已完成千吨级产线规划，并向国内外头部电池厂商批量送样，预计明年启动装车示范。',
        isCatalyst: true,
      },
      {
        key: 'd1',
        dayOffset: -1,
        hms: '16:15:09',
        level: 'B',
        title: '国家统计局：上月规模以上工业企业利润降幅较前月收窄',
        content: '财联社电，高端装备制造与高技术产业利润保持较快增长，制造业盈利结构持续优化。',
        isCatalyst: false,
      },
      {
        key: 'd2',
        dayOffset: -1,
        hms: '18:55:27',
        level: 'C',
        title: '电影局：本周全国院线票房环比回落 市场等待贺岁档定档影片',
        content: '财联社电，非节假日档期观影需求趋淡，影视院线板块短期缺乏重磅片单催化。',
        isCatalyst: false,
      },
      {
        key: 'd3',
        dayOffset: -1,
        hms: '21:40:03',
        level: 'B',
        title: '美股半导体指数隔夜小幅收跌0.6% 市场消化业绩指引',
        content: '财联社电，费城半导体指数窄幅震荡，模拟芯片厂商库存去化节奏略慢于预期。',
        isCatalyst: false,
      },
      {
        key: 'd4',
        dayOffset: 0,
        hms: '08:08:44',
        level: 'B',
        title: '交通运输部：推进高速公路服务区超充桩全覆盖',
        content: '财联社电，今年将新增高速公路充电停车位超6000个，进一步缓解节假日新能源车补能焦虑。',
        isCatalyst: false,
      },
      {
        key: 'd5',
        dayOffset: 0,
        hms: '09:24:12',
        level: 'C',
        title: '央行开展1150亿元逆回购 资金面均衡',
        content: '财联社电，央行公开市场小幅净回笼150亿元，短端利率波动有限。',
        isCatalyst: false,
      },
      {
        key: 'd6',
        dayOffset: 0,
        hms: '10:48:31',
        level: 'B',
        title: '白酒权重早盘震荡翻绿 机构称短期缺乏提价催化',
        content: '财联社电，大消费权重整体走势偏弱，资金偏向中小盘高弹性成长题材。',
        isCatalyst: false,
      },
      {
        key: 'd7',
        dayOffset: 0,
        hms: '13:12:55',
        level: 'B',
        title: '稀土氧化物价格本周稳中有升 轻稀土磁材厂按需补库',
        content: '财联社电，氧化镨钕挂牌价小幅上调，下游风电与工业电机订单平稳。',
        isCatalyst: false,
      },
      {
        key: 'd8',
        dayOffset: 0,
        hms: '14:02:19',
        level: 'C',
        title: '国内焦炭开启新一轮提降落地 煤焦钢利润重新分配',
        content: '财联社电，主流钢厂对焦炭采购价下调50元/吨，独立焦企开工率略有回落。',
        isCatalyst: false,
      },
      {
        key: 'd9',
        dayOffset: 0,
        hms: '14:46:08',
        level: 'B',
        title: '跨境支付概念尾盘零星异动 资金轮动加快',
        content: '财联社电，尾盘部分金融IT小盘股出现脉冲拉升，板块整体持续性仍待观察。',
        isCatalyst: false,
      },
    ],
  },
  {
    id: 'nq-ndsd-plunge',
    kind: 'plunge',
    code: '300750.SZ',
    name: '宁德时代',
    dayOffsetFromEnd: 35,
    actualPct: -7.85,
    catalystMinute: '13:20',
    reason: '午后海外传出新能源补贴法案收紧及欧洲电芯厂建厂审批延期消息，锂电权重放量下挫近8%',
    plates: [
      { name: '锂电池', reason: '海外新能源补贴收紧预期压制电池出海估值，产业链权重普跌' },
    ],
    items: [
      {
        key: 'c1',
        dayOffset: 0,
        hms: '13:18:20',
        level: 'A',
        title: '海外突传：欧美新一轮新能源电池本地化补贴审查趋严 中国电池厂海外技术授权模式面临重新评估',
        content: '财联社电，据海外财经媒体报道，欧美监管机构拟提高动力电池原材料与技术授权的本地化门槛，市场担忧头部锂电厂商海外高毛利产能与授权项目落地节奏受阻。',
        isCatalyst: true,
      },
      {
        key: 'd1',
        dayOffset: -1,
        hms: '16:40:18',
        level: 'B',
        title: '民航局发布冬春航季航班计划 国际客运航班量稳步恢复',
        content: '财联社电，新航季周均国际客运航班计划量较去年同期增长22%，免签航线运力增幅领先。',
        isCatalyst: false,
      },
      {
        key: 'd2',
        dayOffset: -1,
        hms: '19:15:04',
        level: 'B',
        title: '自然资源部：加快推进新一轮找矿突破战略行动',
        content: '财联社电，重点围绕铜、铝、金及战略性小金属加大地质勘探与增储上产力度。',
        isCatalyst: false,
      },
      {
        key: 'd3',
        dayOffset: -1,
        hms: '22:10:52',
        level: 'C',
        title: '欧洲主要股指收盘涨跌不一 奢侈品板块小幅承压',
        content: '财联社电，德国DAX指数微涨0.2%，法国CAC40指数收跌0.4%，奢侈品巨头财报增速放缓。',
        isCatalyst: false,
      },
      {
        key: 'd4',
        dayOffset: 0,
        hms: '08:18:35',
        level: 'B',
        title: '医保局：推动创新药多元支付机制落地 商业健康险目录研究加速',
        content: '财联社电，政策鼓励商业保险与基本医保错位衔接，提升高值创新药可及性。',
        isCatalyst: false,
      },
      {
        key: 'd5',
        dayOffset: 0,
        hms: '09:35:41',
        level: 'B',
        title: '通信运营商板块早盘稳健走高 高股息与云业务增速受关注',
        content: '财联社电，三大运营商资本开支占比持续下降，自由现金流与分红率稳步抬升。',
        isCatalyst: false,
      },
      {
        key: 'd6',
        dayOffset: 0,
        hms: '10:22:09',
        level: 'C',
        title: '全国水泥价格指数本周微涨0.5% 华东地区错峰生产执行较好',
        content: '财联社电，传统施工旺季下局部地区水泥出货率回升至六成左右。',
        isCatalyst: false,
      },
      {
        key: 'd7',
        dayOffset: 0,
        hms: '11:18:27',
        level: 'B',
        title: '软件信创板块早盘局部活跃 党政与金融信创采购招标增加',
        content: '财联社电，数据库与操作系统国产化替代项目密集公示，信创板块午盘前小幅拉升。',
        isCatalyst: false,
      },
      {
        key: 'd8',
        dayOffset: 0,
        hms: '14:15:33',
        level: 'C',
        title: '国内棉花期货震荡整理 新棉收购进度符合预期',
        content: '财联社电，新疆棉区采收有序推进，纺织企业成品库存保持低位。',
        isCatalyst: false,
      },
      {
        key: 'd9',
        dayOffset: 0,
        hms: '14:48:19',
        level: 'B',
        title: '两市北向与机构尾盘小幅调仓 防御类公用事业获净流入',
        content: '财联社电，尾盘大盘权重有所分化，电力与高速板块表现相对抗跌。',
        isCatalyst: false,
      },
    ],
  },
];

export function seedDefaultNewsRecent(tradingDays: string[], firstJournalId: number): NewsQuizRecentPoint[] {
  const n = tradingDays.length;
  const rows: Array<{
    off: number;
    code: string;
    name: string;
    hit: boolean;
    precision: number;
    directionCorrect: boolean;
  }> = [
    { off: 48, code: '601127.SH', name: '赛力斯', hit: true, precision: 0.5, directionCorrect: true },
    { off: 44, code: '300418.SZ', name: '昆仑万维', hit: false, precision: 0, directionCorrect: false },
    { off: 39, code: '603019.SH', name: '中科曙光', hit: true, precision: 0.5, directionCorrect: true },
    { off: 33, code: '002475.SZ', name: '立讯精密', hit: true, precision: 0.67, directionCorrect: true },
    { off: 28, code: '300308.SZ', name: '中际旭创', hit: true, precision: 1.0, directionCorrect: true },
    { off: 22, code: '300750.SZ', name: '宁德时代', hit: false, precision: 0, directionCorrect: true },
    { off: 16, code: '300059.SZ', name: '东方财富', hit: true, precision: 0.5, directionCorrect: true },
    { off: 10, code: '835185.BJ', name: '贝特瑞', hit: true, precision: 1.0, directionCorrect: true },
  ];
  return rows.map((r, idx) => {
    const d = tradingDays[Math.max(0, n - r.off)];
    return {
      id: firstJournalId + idx,
      quizId: `seed-nq-${idx + 1}`,
      date: d,
      code: r.code,
      name: r.name,
      hit: r.hit,
      precision: r.precision,
      directionCorrect: r.directionCorrect,
      createdAt: `${d}T16:10:00Z`,
    };
  });
}

// ==================== Realistic AI Coach Markdown Generator ====================

export function buildMockCoachReview(entries: JournalEntry[]): string {
  if (entries.length === 0) {
    return '### 暂无可点评记录\n\n请先选择至少一条判断日志再发起 AI 教练点评。';
  }

  const lines: string[] = [];
  lines.push(`### 复盘教练点评（共 ${entries.length} 条记录）`);
  lines.push('');
  lines.push('> 本点评聚焦你的**推理过程**与当时市场数据的匹配度，不以单次涨跌论成败，也不预测未来走势。');
  lines.push('');

  let highConfWrong = 0;
  let emptyNotes = 0;
  let ebbBuys = 0;

  for (const [idx, e] of entries.entries()) {
    const plates = getStockPlates(e.code, false).map((p) => p.name);
    const snap = e.sentimentSnapshot;
    const outcome = e.outcome;
    const ret = e.mode === 'minute' ? outcome?.nextOpenRet ?? outcome?.nextCloseRet : outcome?.nextCloseRet;
    const retStr = ret !== null && ret !== undefined ? `${ret >= 0 ? '+' : ''}${ret.toFixed(2)}%` : '待评估';
    const verdict =
      outcome?.correct === true ? '结果正确' : outcome?.correct === false ? '结果错误' : '暂未评估';
    const actionZh =
      e.action === 'buy' ? '买入/看多' : e.action === 'sell' ? '卖出/看空' : e.action === 'hold' ? '持有' : '观望';

    if (e.confidence >= 4 && outcome?.correct === false) highConfWrong++;
    if (!e.note || e.note.trim().length < 6) emptyNotes++;
    if ((e.sentimentPhase === 'ebb' || (snap && snap.brokenRate > 0.35)) && e.action === 'buy') ebbBuys++;

    lines.push(
      `#### ${idx + 1}. ${e.name ?? e.code}（\`${e.code}\` · ${e.stepDate}${e.stepTime ? ` ${e.stepTime}` : ''}）`
    );
    lines.push(
      `- **你的决策**：${actionZh} · 信心 **${e.confidence}/5** · ${verdict}（参考收益 \`${retStr}\`）${
        plates.length > 0 ? ` · 题材：${plates.join(' / ')}` : ''
      }`
    );
    lines.push(`- **你的理由**：${e.note?.trim() ? `「${e.note.trim().replace(/\n+/g, '；')}」` : '（未写理由）'}`);

    // Reasoning vs data alignment
    if (snap) {
      const snapDesc = `涨停 ${snap.nLimitUp} 家、跌停 ${snap.nLimitDown} 家、炸板率 ${(
        (snap.brokenRate > 1 ? snap.brokenRate : snap.brokenRate * 100)
      ).toFixed(1)}%、连板高度 ${snap.maxBoard} 板、昨涨停溢价 ${snap.ydayLimitupRet >= 0 ? '+' : ''}${snap.ydayLimitupRet.toFixed(2)}%`;

      const brokenPct = snap.brokenRate > 1 ? snap.brokenRate : snap.brokenRate * 100;
      if (e.action === 'buy' && (brokenPct >= 35 || snap.ydayLimitupRet < -0.5)) {
        lines.push(
          `- **数据一致性检查**：当时情绪快照为 ${snapDesc}。属于**高炸板/负溢价的逆风环境**，你的看多操作与大环境存在明显背离，即使偶尔做对，运气成分也偏高。`
        );
      } else if (e.action === 'buy' && snap.nLimitUp >= 55 && snap.ydayLimitupRet > 1) {
        lines.push(
          `- **数据一致性检查**：当时情绪快照为 ${snapDesc}，处于顺风修复/活跃窗口，顺势博弈前排逻辑与数据一致。`
        );
      } else if (e.action === 'flat' || e.action === 'sell') {
        lines.push(
          `- **数据一致性检查**：当时情绪快照为 ${snapDesc}。你在不确定或分歧窗口主动收缩动作，体现了风险边界意识。`
        );
      } else {
        lines.push(
          `- **数据一致性检查**：当时情绪快照为 ${snapDesc}，情绪偏中性，此时更依赖个股在题材中的身位与分时承接质量。`
        );
      }
    }

    // Missing info & luck assessment
    if (!e.note || e.note.trim().length < 6) {
      lines.push(
        '- **遗漏信息与运气评估**：缺少书面推理记录，事后无法区分是“看懂结构”还是“蒙对方向”，建议每笔至少写明**情绪阶段 + 题材地位 + 失效条件**。'
      );
    } else if (outcome?.correct === true && e.confidence <= 2) {
      lines.push(
        '- **遗漏信息与运气评估**：虽然结果正确，但你的信心打分仅 1–2 分，说明当时并未形成清晰把握，存在一定运气成分，不宜据此放大仓位。'
      );
    } else if (outcome?.correct === false && e.confidence >= 4) {
      lines.push(
        '- **遗漏信息与运气评估**：高信心却判错，是最值得放入错题本的样本——复盘时重点核对**是否忽略了板块后排掉队、炸板率抬升或前高套牢抛压**。'
      );
    } else {
      lines.push(
        '- **遗漏信息与运气评估**：推理框架相对完整；可进一步补充**次日若低开不及预期时的退出底线**，避免盘中情绪化决策。'
      );
    }
    lines.push('');
  }

  lines.push('### 下次可执行的 2 条改进');
  if (ebbBuys > 0) {
    lines.push('1. **建立逆风过滤硬规则**：当市场炸板率超过 35% 或昨涨停溢价为负时，强制将最高信心上限锁定为 2 分，仅观察不追高。');
  } else if (highConfWrong > 0) {
    lines.push('1. **校准高信心触发条件**：给 4–5 分前必须同时满足“情绪修复/主升 + 题材前排核心 + 分时承接放量”三项，缺一项则降为 3 分或观望。');
  } else {
    lines.push('1. **补齐失效条件（止损假设）**：每次提交判断前，在备注末尾固定多写一句“若次日低开超过 X% 或板块龙头断板即认错”，把逻辑闭环。');
  }

  if (emptyNotes > 0) {
    lines.push('2. **杜绝无理由下单**：开启盲测“三行模板（情绪 / 地位 / 判断）”，至少写满 15 字再按快捷键提交。');
  } else {
    lines.push('2. **错题定时回炉**：对本次暴露出的高信心错单与逆风买单，通过「错题本」在 1/3/7 天后隐藏名称二次盲测，验证是否真正改掉惯性。');
  }

  return lines.join('\n');
}

export function seedDefaultCoachHistory(entries: JournalEntry[]): CoachHistoryItem[] {
  const sampleA = entries.filter((e) => e.mode === 'daily').slice(0, 2);
  const sampleB = entries.filter((e) => e.mode === 'minute').slice(0, 1);
  const history: CoachHistoryItem[] = [];

  if (sampleA.length > 0) {
    const ids = sampleA.map((e) => e.id).sort((a, b) => a - b);
    history.push({
      key: ids.join(','),
      entryIds: ids,
      markdown: buildMockCoachReview(sampleA),
      createdAt: new Date(Date.now() - 3600 * 1000 * 18).toISOString(),
      model: 'gpt-4o-mini',
    });
  }
  if (sampleB.length > 0) {
    const ids = sampleB.map((e) => e.id).sort((a, b) => a - b);
    history.push({
      key: ids.join(','),
      entryIds: ids,
      markdown: buildMockCoachReview(sampleB),
      createdAt: new Date(Date.now() - 3600 * 1000 * 48).toISOString(),
      model: 'gpt-4o-mini',
    });
  }
  return history;
}
