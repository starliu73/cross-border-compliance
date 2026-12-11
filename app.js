/* ================= CrossBorder Compliance DB · App ================= */
(function () {
  'use strict';

  const { META, SOURCES, REGIONS, CATEGORIES, COUNTRIES, TIMELINE, RULES } = window.CB;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const TODAY = '2026-11-13';

  const state = {
    view: 'overview',
    query: '',
    region: '全部',
    risk: '全部',
    eprOnly: false,
    compare: ['EU', 'US', 'JP', 'GB'],
    year: '全部',
    tlRegion: '全部',
    markets: ['EU', 'US', 'JP'],
    cats: ['electron', 'battery'],
    checks: {},
    tab: 'overview',
    drawerId: null,
    theme: 'dark'
  };

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function hl(text, q) {
    const safe = esc(text);
    if (!q || !q.trim()) return safe;
    const term = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return safe.replace(new RegExp('(' + term + ')', 'gi'), '<span class="hl">$1</span>'); }
    catch (e) { return safe; }
  }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(t._timer); t._timer = setTimeout(() => t.classList.remove('show'), 2200);
  }
  function riskName(n) { return ({ 5: '极高', 4: '较高', 3: '中等', 2: '较低', 1: '低' })[n] || '中等'; }
  function tierName(t) { return ({ core: '核心市场', growth: '增长市场', watch: '谨慎进入' })[t] || ''; }
  function confBadge(c) {
    const map = { official: ['official', '官方为主'], mixed: ['media', '混合来源'], industry: ['industry', '待复核较多'] };
    const [cls, txt] = map[c] || map.mixed;
    return '<span class="badge ' + cls + '">' + txt + '</span>';
  }
  function country(id) { return COUNTRIES.filter(c => c.id === id)[0]; }
  function sourceBadge(id) {
    const s = SOURCES[id]; if (!s) return '';
    const cls = s.tier === 'official' ? 'official' : (s.tier === 'media' ? 'media' : 'industry');
    const label = s.tier === 'official' ? '官方' : (s.tier === 'media' ? '媒体' : '待复核');
    return '<span class="badge ' + cls + '">' + label + '</span>';
  }
  function searchable(c) {
    const parts = [c.id, c.name, c.en, c.region, c.currency, c.market, c.summary,
      (c.highlights || []).join(' '), JSON.stringify(c.vat), JSON.stringify(c.customs),
      JSON.stringify(c.product), JSON.stringify(c.epr), JSON.stringify(c.data),
      (c.restricted || []).join(' '), (c.penalties || []).join(' '), (c.actions || []).join(' ')];
    return parts.join(' ').toLowerCase();
  }
  function download(filename, content, type) {
    const mime = type || 'text/plain;charset=utf-8';
    const bom = mime.indexOf('csv') >= 0 ? '\uFEFF' : '';
    const blob = new Blob([bom + content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  function csvCell(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
  function toCsv(rows) { return rows.map(r => r.map(csvCell).join(',')).join('\r\n'); }
  function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function load(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }

  /* ---------- view routing ---------- */
  const VIEWS = ['overview', 'countries', 'matrix', 'timeline', 'checklist', 'about'];
  function switchView(v, push) {
    if (VIEWS.indexOf(v) < 0) v = 'overview';
    const changed = state.view !== v;
    state.view = v;
    $$('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + v));
    $$('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === v));
    if (push !== false) location.hash = '#/' + v;
    if (v === 'matrix') renderMatrix();
    if (v === 'timeline') renderTimeline();
    if (v === 'checklist') renderChecklist();
    if (changed) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- KPI + overview ---------- */
  function renderOverview() {
    const high = COUNTRIES.filter(c => c.risk === 5).length;
    const n2026 = TIMELINE.filter(t => t.date.indexOf('2026') === 0).length;
    const review = COUNTRIES.filter(c => c.confidence === 'industry').length;
    const kpis = [
      { label: '覆盖国家 / 地区', value: COUNTRIES.length, unit: '个', note: REGIONS.length + ' 个区域 · 含欧盟统一规则', cls: 'accent' },
      { label: '极高风险市场', value: high, unit: '个', note: '规则密集且执法趋严', cls: 'danger' },
      { label: '2026 年法规节点', value: n2026, unit: '项', note: '已生效与即将生效合计', cls: 'warn' },
      { label: '待复核档案', value: review, unit: '个', note: '行业口径为主，须二次核验', cls: '' }
    ];
    $('#kpiGrid').innerHTML = kpis.map(k =>
      '<div class="kpi ' + k.cls + '"><div class="kpi-label">' + k.label + '</div>' +
      '<div class="kpi-value">' + k.value + '<span class="unit">' + k.unit + '</span></div>' +
      '<div class="kpi-note">' + k.note + '</div></div>').join('');

    // 近期节点：过去 3 条 + 未来 2 条
    const sorted = TIMELINE.slice().sort((a, b) => a.date.localeCompare(b.date));
    let idx = sorted.findIndex(t => t.date > TODAY);
    if (idx < 0) idx = sorted.length;
    const near = sorted.slice(Math.max(0, idx - 3), Math.min(sorted.length, idx + 2));
    $('#overviewTimeline').innerHTML = near.map(t =>
      '<div class="trend-item"><div class="trend-dot' + (t.level === 'high' ? ' hot' : '') + '"></div>' +
      '<div class="trend-txt"><b>' + esc(t.title) + '</b><br>' + esc(t.body.length > 68 ? t.body.slice(0, 68) + '…' : t.body) + '</div>' +
      '<div class="trend-date">' + esc(t.date.slice(0, 7)) + '</div></div>').join('');

    function bars(items, max) {
      return items.map(i =>
        '<div class="bar-row"><div class="bar-label">' + esc(i.label) + '</div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + (i.value / max * 100).toFixed(1) + '%"></div></div>' +
        '<div class="bar-val">' + i.value + '</div></div>').join('');
    }
    const regionData = REGIONS.map(r => ({ label: r, value: COUNTRIES.filter(c => c.region === r).length }));
    $('#regionBars').innerHTML = '<div class="hint" style="margin-bottom:10px">按区域</div>' +
      bars(regionData, Math.max.apply(null, regionData.map(d => d.value)));
    const riskData = [5, 4, 3].map(n => ({ label: '风险 ' + n + ' 级', value: COUNTRIES.filter(c => c.risk === n).length }));
    $('#riskBars').innerHTML = '<div class="hint" style="margin-bottom:10px">按风险等级</div>' +
      bars(riskData, Math.max.apply(null, riskData.map(d => d.value)));

    $('#overviewCards').innerHTML = COUNTRIES.filter(c => c.tier === 'core').slice(0, 6).map(countryCard).join('');
  }

  /* ---------- country cards ---------- */
  function countryCard(c) {
    const tags = ['<span class="tag">' + esc(c.region) + '</span>', '<span class="tag">' + esc(c.currency) + '</span>'];
    if (c.epr && c.epr.required) tags.push('<span class="tag a">EPR 强制</span>');
    if (c.eu) tags.push('<span class="tag">叠加欧盟规则</span>');
    (c.product && c.product.certs ? c.product.certs.slice(0, 1) : []).forEach(x => tags.push('<span class="tag">' + esc(x) + '</span>'));
    return '<article class="country-card risk-bg-' + c.risk + '" data-id="' + c.id + '">' +
      '<div class="cc-top"><div><span class="cc-code">' + esc(c.code) + '</span>' +
      '<div class="cc-name" style="margin-top:9px">' + hl(c.name, state.query) + '</div>' +
      '<div class="cc-en">' + esc(c.en) + '</div></div></div>' +
      '<p class="cc-summary">' + hl(c.summary, state.query) + '</p>' +
      '<div class="cc-tags">' + tags.join('') + '</div>' +
      '<div class="cc-foot"><span class="risk-pill risk-' + c.risk + '"><span class="risk-dot"></span>风险 ' + c.risk + ' · ' + riskName(c.risk) + '</span>' +
      '<span>' + esc(tierName(c.tier)) + ' →</span></div></article>';
  }

  function filteredCountries() {
    const q = state.query.trim().toLowerCase();
    return COUNTRIES.filter(c => {
      if (state.region !== '全部' && c.region !== state.region) return false;
      if (state.risk !== '全部' && String(c.risk) !== state.risk) return false;
      if (state.eprOnly && !(c.epr && c.epr.required)) return false;
      if (q && searchable(c).indexOf(q) < 0) return false;
      return true;
    });
  }

  function renderCountries() {
    const list = filteredCountries();
    $('#countryCount').innerHTML = '匹配 <b class="accent mono">' + list.length + '</b> / ' + COUNTRIES.length + ' 个市场' +
      (state.query ? ' · 关键词「<b class="accent">' + esc(state.query) + '</b>」' : '');
    $('#countryGrid').innerHTML = list.length ? list.map(countryCard).join('') :
      '<div class="empty" style="grid-column:1/-1"><div class="e-icon">⌕</div>没有匹配的市场，试试更短的关键词或清除筛选</div>';
  }

  function renderFilters() {
    $('#regionChips').innerHTML = ['全部'].concat(REGIONS).map(r =>
      '<button class="chip' + (state.region === r ? ' active' : '') + '" data-region="' + r + '">' + r + '</button>').join('');
    $('#riskChips').innerHTML = ['全部', '5', '4', '3'].map(r =>
      '<button class="chip' + (state.risk === r ? ' active' : '') + '" data-risk="' + r + '">' +
      (r === '全部' ? '全部' : r + ' 级') + '</button>').join('');
    $('#eprOnly').classList.toggle('active', state.eprOnly);
  }

  /* ---------- drawer ---------- */
  const TABS = [
    { id: 'overview', name: '概览' },
    { id: 'tax', name: '税务与清关' },
    { id: 'product', name: '产品与 EPR' },
    { id: 'data', name: '数据与风险' },
    { id: 'actions', name: '合规动作' },
    { id: 'sources', name: '来源' }
  ];

  function block(icon, title, inner) {
    return '<div class="detail-block"><div class="db-head"><span class="dbi">' + icon + '</span><h3>' + title + '</h3></div>' + inner + '</div>';
  }
  function kv(rows) {
    return '<dl class="kv">' + rows.map(r =>
      '<dt>' + r[0] + '</dt><dd>' + (r[1] || '<span class="hint">—</span>') + '</dd>').join('') + '</dl>';
  }
  function bullets(arr, empty) {
    if (!arr || !arr.length) return '<div class="hint">' + (empty || '暂无记录') + '</div>';
    return '<ul class="bullets">' + arr.map(x => '<li>' + hl(x, state.query) + '</li>').join('') + '</ul>';
  }

  function openDrawer(id) {
    const c = country(id); if (!c) return;
    state.drawerId = id; state.tab = 'overview';
    state.returnView = state.view;
    renderDrawer();
    $('#drawer').classList.add('show'); $('#drawerMask').classList.add('show');
    document.body.style.overflow = 'hidden';
    location.hash = '#/country/' + id;
  }
  function closeDrawer() {
    $('#drawer').classList.remove('show'); $('#drawerMask').classList.remove('show');
    document.body.style.overflow = ''; state.drawerId = null;
    if (location.hash.indexOf('#/country/') === 0) location.hash = '#/' + (state.returnView || 'countries');
  }
  function renderDrawer() {
    const c = country(state.drawerId); if (!c) return;
    $('#drawerHead').innerHTML =
      '<div class="dh-top"><div class="dh-title"><span class="cc-code">' + esc(c.code) + '</span>' +
      '<div><h2>' + esc(c.name) + '</h2><div class="dh-en">' + esc(c.en) + ' · ' + esc(c.market) + '</div></div></div>' +
      '<button class="close-btn" id="closeDrawer" title="关闭">×</button></div>' +
      '<div class="dh-meta"><span class="risk-pill risk-' + c.risk + '" style="font-size:12px"><span class="risk-dot"></span>风险 ' + c.risk + ' / 5 · ' + riskName(c.risk) + '</span>' +
      '<span class="badge grey">' + esc(c.region) + '</span><span class="badge grey">' + esc(c.currency) + '</span>' +
      '<span class="badge grey">' + esc(tierName(c.tier)) + '</span>' + confBadge(c.confidence) +
      (c.eu ? '<span class="badge media">叠加欧盟统一规则</span>' : '') + '</div>';

    $('#drawerTabs').innerHTML = TABS.map(t =>
      '<button class="tab' + (state.tab === t.id ? ' active' : '') + '" data-tab="' + t.id + '">' + t.name + '</button>').join('');

    const q = state.query;
    let html = '';

    /* 概览 */
    html += '<div class="tabpane' + (state.tab === 'overview' ? ' active' : '') + '" data-pane="overview">' +
      block('◆', '市场判断', '<p style="margin:0;font-size:12.8px;color:var(--text);line-height:1.75">' + hl(c.summary, q) + '</p>' +
        '<div class="cc-tags" style="margin-top:12px">' + (c.highlights || []).map(h => '<span class="tag a">' + hl(h, q) + '</span>').join('') + '</div>') +
      block('≡', '基础信息', kv([
        ['国家代码', '<span class="accent mono">' + esc(c.code) + '</span>'],
        ['区域', esc(c.region)], ['结算货币', esc(c.currency)],
        ['市场定位', esc(c.market)], ['风险等级', '<span class="risk-' + c.risk + '">' + c.risk + ' / 5 · ' + riskName(c.risk) + '</span>'],
        ['数据快照', '<span class="mono">' + esc(META.asOf) + '</span>']
      ])) + relatedTimeline(c) + '</div>';

    /* 税务与清关 */
    html += '<div class="tabpane' + (state.tab === 'tax' ? ' active' : '') + '" data-pane="tax">' +
      block('¥', '流转税 / 增值税', kv([
        ['税种', '<span class="hl">' + hl(c.vat.name, q) + '</span>'],
        ['税率', hl(c.vat.rate, q)], ['注册门槛', hl(c.vat.threshold, q)],
        ['注册与代表', hl(c.vat.registration, q)], ['平台代扣', hl(c.vat.platform, q)]
      ]) + (c.vat.note ? '<div class="notice">' + hl(c.vat.note, q) + '</div>' : '')) +
      block('⇥', '低值免税与关税', kv([
        ['de minimis', '<span class="hl">' + hl(c.customs.deMinimis, q) + '</span>'],
        ['关税规则', hl(c.customs.duty, q)], ['生效时间', '<span class="mono accent">' + esc(c.customs.effective) + '</span>']
      ]) + (c.customs.note ? '<div class="notice">' + hl(c.customs.note, q) + '</div>' : '')) +
      block('!', '税负结论', '<p style="margin:0;font-size:12.5px;line-height:1.75;color:var(--muted)">' +
        '低值直邮的免税红利在本市场' + (c.customs.deMinimis.indexOf('取消') >= 0 || c.customs.deMinimis.indexOf('终止') >= 0 || c.customs.deMinimis.indexOf('已') === 0 ? '<span class="accent">已终结</span>' : '<span class="accent">受到明显限制</span>') +
        '。建议以「含税到岸成本」重算定价，并对比海外仓批量清关方案。</p>') + '</div>';

    /* 产品与 EPR */
    html += '<div class="tabpane' + (state.tab === 'product' ? ' active' : '') + '" data-pane="product">' +
      block('◈', '强制认证与标识', kv([['认证清单', (c.product.certs || []).map(x => '<span class="tag" style="display:inline-block;margin:0 4px 4px 0">' + hl(x, q) + '</span>').join('')],
        ['标签与语言', hl(c.product.labeling, q)], ['境内责任人', hl(c.product.rep, q)]])) +
      block('♻', '生产者责任延伸 EPR', kv([
        ['是否强制', c.epr.required ? '<span class="accent">是 · 须逐国注册并回填平台</span>' : '<span class="hint">无全国统一强制要求</span>'],
        ['覆盖品类', (c.epr.items || []).join(' / ') || '—'],
        ['主管机构', esc(c.epr.authority)]
      ]) + (c.epr.note ? '<div class="notice">' + hl(c.epr.note, q) + '</div>' : '')) + '</div>';

    /* 数据与风险 */
    html += '<div class="tabpane' + (state.tab === 'data' ? ' active' : '') + '" data-pane="data">' +
      block('⛨', '数据与平台申报', kv([['隐私法规', hl(c.data.privacy, q)], ['平台报送', hl(c.data.reporting, q)]]) +
        (c.data.note ? '<div class="notice">' + hl(c.data.note, q) + '</div>' : '')) +
      block('⊘', '常见禁限售', bullets(c.restricted)) +
      block('⚠', '典型处罚与业务后果', bullets(c.penalties)) + '</div>';

    /* 合规动作 */
    html += '<div class="tabpane' + (state.tab === 'actions' ? ' active' : '') + '" data-pane="actions">' +
      '<div class="conf-line">按优先级排序，可直接转为内部待办 · ' + (c.actions || []).length + ' 项</div>' +
      '<div class="action-list">' + (c.actions || []).map((a, i) =>
        '<div class="action-item"><span class="ai-n">' + String(i + 1).padStart(2, '0') + '</span><span>' + hl(a, q) + '</span></div>').join('') + '</div>' +
      '<div style="margin-top:14px"><button class="btn btn-sm btn-primary" id="drawerAddCompare">将 ' + esc(c.code) + ' 加入对比矩阵</button></div></div>';

    /* 来源 */
    html += '<div class="tabpane' + (state.tab === 'sources' ? ' active' : '') + '" data-pane="sources">' +
      '<div class="conf-line">该档案整体可靠度 ' + confBadge(c.confidence) + ' · 点击链接直达原文核验</div>' +
      '<div class="detail-block">' + (c.sourceIds || []).map(id => {
        const s = SOURCES[id]; if (!s) return '';
        return '<div class="src-item">' + sourceBadge(id) + '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + ' ↗</a></div>';
      }).join('') + '</div>' +
      '<div class="disclaimer"><b>核验提醒：</b>标注「待复核」的来源为行业媒体或服务商解读，税率、门槛、罚款比例与成本估算可能滞后或存在口径差异。请以目的国官方公报为准。</div></div>';

    $('#drawerBody').innerHTML = html;
    $('#drawerBody').scrollTop = 0;
  }
  function relatedTimeline(c) {
    const ids = [c.id]; if (c.eu) ids.push('EU');
    const items = TIMELINE.filter(t => t.tags.some(g => ids.indexOf(g) >= 0))
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
    if (!items.length) return '';
    return block('⌁', '相关法规节点', '<div class="timeline" style="padding-left:22px">' + items.map(t =>
      '<div class="tl-item' + (t.level === 'high' ? ' high' : '') + '"><span class="tl-dot"></span>' +
      '<div style="font-size:12.5px"><span class="mono accent">' + esc(t.date) + '</span> · ' + esc(t.title) + '</div>' +
      '<div class="hint" style="margin-top:3px">' + esc(t.body.slice(0, 90)) + (t.body.length > 90 ? '…' : '') + '</div></div>').join('') + '</div>');
  }

  /* ---------- matrix ---------- */
  const MATRIX_ROWS = [
    { k: '风险等级', f: c => '<span class="risk-' + c.risk + '">' + c.risk + ' / 5 · ' + riskName(c.risk) + '</span>' },
    { k: '市场定位', f: c => esc(c.market) },
    { k: '流转税种 / 税率', f: c => '<b>' + esc(c.vat.name) + '</b><br>' + esc(c.vat.rate) },
    { k: '注册门槛', f: c => esc(c.vat.threshold) },
    { k: '平台代扣', f: c => esc(c.vat.platform) },
    { k: 'de minimis', f: c => '<span class="hl">' + esc(c.customs.deMinimis) + '</span>' },
    { k: '关税规则', f: c => esc(c.customs.duty) },
    { k: '生效时间', f: c => '<span class="mono">' + esc(c.customs.effective) + '</span>' },
    { k: '强制认证', f: c => (c.product.certs || []).join(' · ') },
    { k: '标签 / 责任人', f: c => esc(c.product.labeling) + '<br><span class="hint">' + esc(c.product.rep) + '</span>' },
    { k: 'EPR', f: c => (c.epr.required ? '<span class="accent">强制</span> · ' : '非强制 · ') + (c.epr.items || []).join(' / ') },
    { k: '隐私 / 报送', f: c => esc(c.data.privacy) + '<br><span class="hint">' + esc(c.data.reporting) + '</span>' },
    { k: '优先动作', f: c => (c.actions || []).length + ' 项可转待办' },
    { k: '来源可靠度', f: c => confBadge(c.confidence) }
  ];
  function renderMatrix() {
    $('#matrixPicker').innerHTML = COUNTRIES.map(c =>
      '<button class="chip' + (state.compare.indexOf(c.id) >= 0 ? ' sel' : '') + '" data-mc="' + c.id + '">' +
      esc(c.code) + ' · ' + esc(c.name.replace('（统一规则）', '')) + '</button>').join('');
    const sel = state.compare.map(country).filter(Boolean);
    $('#matrixHint').innerHTML = '已选 <b class="accent mono">' + sel.length + '</b> / 4 个市场 · 点击上方标签增删';
    if (!sel.length) {
      $('#matrixWrap').innerHTML = '<div class="empty" style="border:none">请选择至少一个市场进行对比</div>'; return;
    }
    let h = '<table class="matrix"><thead><tr><th style="width:138px">对比维度</th>' +
      sel.map(c => '<th><span class="accent mono">' + esc(c.code) + '</span><br>' + esc(c.name) + '</th>').join('') + '</tr></thead><tbody>';
    MATRIX_ROWS.forEach(row => {
      h += '<tr><th class="rowhead">' + row.k + '</th>' + sel.map(c => '<td>' + row.f(c) + '</td>').join('') + '</tr>';
    });
    h += '</tbody></table>';
    $('#matrixWrap').innerHTML = h;
  }
  function toggleCompare(id) {
    const i = state.compare.indexOf(id);
    if (i >= 0) state.compare.splice(i, 1);
    else {
      if (state.compare.length >= 4) { toast('最多同时对比 4 个市场'); return; }
      state.compare.push(id);
    }
    save('cb:compare', state.compare); renderMatrix();
  }

  /* ---------- timeline ---------- */
  function renderTimeline() {
    const years = ['全部'].concat(Array.from(new Set(TIMELINE.map(t => t.date.slice(0, 4)))).sort());
    $('#yearChips').innerHTML = years.map(y =>
      '<button class="chip' + (state.year === y ? ' active' : '') + '" data-year="' + y + '">' + y + '</button>').join('');
    $('#tlRegionChips').innerHTML = ['全部'].concat(REGIONS).map(r =>
      '<button class="chip' + (state.tlRegion === r ? ' active' : '') + '" data-tlregion="' + r + '">' + r + '</button>').join('');

    const q = state.query.trim().toLowerCase();
    const list = TIMELINE.filter(t => {
      if (state.year !== '全部' && t.date.slice(0, 4) !== state.year) return false;
      if (state.tlRegion !== '全部') {
        const ok = t.tags.some(tag => {
          if (tag === 'EU') return state.tlRegion === '欧洲';
          const c = country(tag); return c && c.region === state.tlRegion;
        });
        if (!ok) return false;
      }
      if (q && (t.title + t.body + t.tags.join(' ') + t.date).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort((a, b) => b.date.localeCompare(a.date));

    $('#timelineCount').innerHTML = '共 <b class="accent mono">' + list.length + '</b> 个节点 · 按日期倒序 · 已生效节点降低透明度';
    $('#timelineList').innerHTML = list.length ? list.map(t => {
      const past = t.date <= TODAY;
      const s = SOURCES[t.src];
      return '<div class="tl-item ' + t.level + (past ? ' tl-past' : '') + '"><span class="tl-dot"></span>' +
        '<div class="tl-card"><div class="tl-top"><span class="tl-date">' + esc(t.date) + '</span>' +
        '<span class="tl-title">' + hl(t.title, state.query) + '</span>' +
        (!past ? '<span class="badge media">即将生效</span>' : '') + '</div>' +
        '<div class="tl-body">' + hl(t.body, state.query) + '</div>' +
        '<div class="tl-tags">' + t.tags.map(g => '<span class="tag">' + esc(g) + '</span>').join('') +
        (s ? '<a class="tag a" href="' + esc(s.url) + '" target="_blank" rel="noopener">来源：' + esc(s.name.slice(0, 22)) + '… ↗</a>' : '') +
        '</div></div></div>';
    }).join('') : '<div class="empty"><div class="e-icon">⌁</div>没有匹配的法规节点</div>';
  }

  /* ---------- checklist ---------- */
  function applicableRules() {
    const scope = new Set(state.markets);
    if (state.markets.some(id => { const c = country(id); return c && c.eu; })) scope.add('EU');
    const cats = state.cats;
    return RULES.filter(r => {
      const scopeOk = r.scope === 'all' || r.scope.some(s => scope.has(s));
      if (!scopeOk) return false;
      if (!r.cats.length) return true;
      if (cats.indexOf('general') >= 0 && cats.length === 1) return false;
      return r.cats.some(c => cats.indexOf(c) >= 0);
    }).sort((a, b) => a.priority.localeCompare(b.priority));
  }
  function renderChecklist() {
    $('#marketChips').innerHTML = COUNTRIES.map(c =>
      '<button class="chip mini' + (state.markets.indexOf(c.id) >= 0 ? ' active' : '') + '" data-mk="' + c.id + '">' + esc(c.code) + '</button>').join('');
    $('#categoryChips').innerHTML = CATEGORIES.map(c =>
      '<button class="chip mini' + (state.cats.indexOf(c.id) >= 0 ? ' active' : '') + '" data-ct="' + c.id + '">' + esc(c.name) + '</button>').join('');
    $('#marketSelCount').textContent = '已选 ' + state.markets.length + ' 个';
    $('#catSelCount').textContent = '已选 ' + state.cats.length + ' 个';

    const list = applicableRules();
    const done = list.filter(r => state.checks[r.id]).length;
    $('#progressFill').style.width = (list.length ? done / list.length * 100 : 0) + '%';
    $('#progressTxt').textContent = done + ' / ' + list.length + ' 已完成';

    if (!list.length) {
      $('#checklistBody').innerHTML = '<div class="empty"><div class="e-icon">✓</div>请选择至少一个目标市场与商品品类</div>'; return;
    }
    const groups = {};
    list.forEach(r => { (groups[r.priority] = groups[r.priority] || []).push(r); });
    const label = { P0: 'P0 · 准入前必须完成', P1: 'P1 · 上线与运营同步', P2: 'P2 · 持续优化' };
    let h = '';
    ['P0', 'P1', 'P2'].forEach(p => {
      if (!groups[p] || !groups[p].length) return;
      h += '<div class="cl-group-title">' + label[p] + '（' + groups[p].length + '）</div>';
      groups[p].forEach(r => {
        const isDone = !!state.checks[r.id];
        const scopeTxt = r.scope === 'all' ? '全部市场' : r.scope.join(' / ');
        h += '<div class="cl-item' + (isDone ? ' done' : '') + '" data-rule="' + r.id + '">' +
          '<div class="cl-check">✓</div><div class="cl-main">' +
          '<div class="cl-title">' + esc(r.title) + '</div>' +
          '<div class="cl-detail">' + esc(r.detail) + '</div>' +
          '<div class="cl-basis">依据：' + esc(r.basis) + ' · 适用：' + esc(scopeTxt) + '</div></div>' +
          '<div class="cl-side"><span class="prio ' + r.priority + '">' + r.priority + '</span></div></div>';
      });
    });
    $('#checklistBody').innerHTML = h;
  }
  function toggleRule(id) {
    state.checks[id] = !state.checks[id];
    if (!state.checks[id]) delete state.checks[id];
    save('cb:checks', state.checks); renderChecklist();
  }

  /* ---------- about ---------- */
  function renderAbout() {
    $('#aboutScope').innerHTML =
      '<p>当前收录 <strong>' + COUNTRIES.length + '</strong> 个国家 / 地区，覆盖 <strong>' + REGIONS.length + '</strong> 个区域（欧洲、北美、拉美、亚太、中东）。其中「欧盟（统一规则）」是一条独立档案，各成员国档案标有<strong>叠加欧盟规则</strong>标记，避免重复阅读。</p>' +
      '<p>法规时间线收录 <strong>' + TIMELINE.length + '</strong> 个关键生效节点（2021–2029），合规自检引擎内置 <strong>' + RULES.length + '</strong> 条规则，按目标市场与商品品类动态生成待办。</p>' +
      '<p>每个字段都尽量给出<strong>法规名称、生效日期与口径边界</strong>；对无法从官方原文确认的数值，明确写入「须复核」，而不是编造精确数字。</p>' +
      '<p>数据快照：<span class="mono accent">' + esc(META.asOf) + '</span> · 版本 <span class="mono accent">' + esc(META.version) + '</span></p>';
    $('#sourceCount').textContent = Object.keys(SOURCES).length + ' 条';
    $('#aboutSources').innerHTML = Object.keys(SOURCES).map(id => {
      const s = SOURCES[id];
      return '<div class="src-item">' + sourceBadge(id) + '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + ' ↗</a></div>';
    }).join('');
  }

  /* ---------- exports ---------- */
  function exportAll() {
    const payload = {
      meta: META, sources: SOURCES, regions: REGIONS, categories: CATEGORIES,
      countries: COUNTRIES, timeline: TIMELINE, rules: RULES,
      exportedAt: new Date().toISOString()
    };
    download('cross-border-compliance-db-' + META.asOf + '.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    toast('已导出完整合规数据库 JSON');
  }
  function exportMatrixCsv() {
    const sel = state.compare.map(country).filter(Boolean);
    if (!sel.length) { toast('请先选择市场'); return; }
    const rows = [['对比维度'].concat(sel.map(c => c.code + ' ' + c.name))];
    MATRIX_ROWS.forEach(r => rows.push([r.k].concat(sel.map(c => r.f(c).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))));
    download('compliance-matrix-' + META.asOf + '.csv', toCsv(rows), 'text/csv;charset=utf-8');
    toast('已导出对比矩阵 CSV');
  }
  function exportChecklistCsv() {
    const list = applicableRules();
    if (!list.length) { toast('清单为空'); return; }
    const rows = [['优先级', '合规动作', '执行说明', '依据', '适用市场', '状态']];
    list.forEach(r => rows.push([r.priority, r.title, r.detail, r.basis,
      r.scope === 'all' ? '全部市场' : r.scope.join(' / '), state.checks[r.id] ? '已完成' : '待办']));
    download('compliance-checklist-' + META.asOf + '.csv', toCsv(rows), 'text/csv;charset=utf-8');
    toast('已导出合规自检清单 CSV');
  }

  /* ---------- events ---------- */
  function bind() {
    $('#nav').addEventListener('click', e => {
      const b = e.target.closest('.nav-item'); if (b) switchView(b.dataset.view);
    });
    document.addEventListener('click', e => {
      const goto = e.target.closest('[data-goto]');
      if (goto) { switchView(goto.dataset.goto); return; }
      const card = e.target.closest('.country-card');
      if (card) { openDrawer(card.dataset.id); return; }
    });

    // filters
    $('#regionChips').addEventListener('click', e => {
      const b = e.target.closest('[data-region]'); if (!b) return;
      state.region = b.dataset.region; renderFilters(); renderCountries();
    });
    $('#riskChips').addEventListener('click', e => {
      const b = e.target.closest('[data-risk]'); if (!b) return;
      state.risk = b.dataset.risk; renderFilters(); renderCountries();
    });
    $('#eprOnly').addEventListener('click', () => { state.eprOnly = !state.eprOnly; renderFilters(); renderCountries(); });
    $('#clearFilters').addEventListener('click', () => {
      state.region = '全部'; state.risk = '全部'; state.eprOnly = false; state.query = '';
      $('#globalSearch').value = ''; renderFilters(); renderCountries();
    });
    $('#compareSelected').addEventListener('click', () => {
      const list = filteredCountries();
      state.compare = list.slice(0, 4).map(c => c.id);
      save('cb:compare', state.compare); switchView('matrix');
      toast('已将前 ' + state.compare.length + ' 个市场加入对比');
    });

    // global search
    const si = $('#globalSearch');
    si.addEventListener('input', () => {
      state.query = si.value;
      if (state.view !== 'countries') switchView('countries', false);
      renderCountries();
      if (state.drawerId) renderDrawer();
    });
    document.addEventListener('keydown', e => {
      if (e.key === '/' && document.activeElement !== si) { e.preventDefault(); si.focus(); si.select(); }
      if (e.key === 'Escape') {
        if (state.drawerId) closeDrawer();
        else if (document.activeElement === si) { si.value = ''; state.query = ''; si.blur(); renderCountries(); }
      }
    });

    // drawer
    $('#drawerMask').addEventListener('click', closeDrawer);
    $('#drawer').addEventListener('click', e => {
      if (e.target.closest('#closeDrawer')) { closeDrawer(); return; }
      const tab = e.target.closest('[data-tab]');
      if (tab) { state.tab = tab.dataset.tab; renderDrawer(); return; }
      if (e.target.closest('#drawerAddCompare')) {
        toggleCompare(state.drawerId); closeDrawer(); switchView('matrix'); toast('已加入对比矩阵');
      }
    });

    // matrix
    $('#matrixPicker').addEventListener('click', e => {
      const b = e.target.closest('[data-mc]'); if (b) toggleCompare(b.dataset.mc);
    });
    $('#matrixDefault').addEventListener('click', () => {
      state.compare = ['EU', 'US', 'JP', 'GB']; save('cb:compare', state.compare); renderMatrix();
    });
    $('#matrixCsv').addEventListener('click', exportMatrixCsv);

    // timeline
    $('#yearChips').addEventListener('click', e => {
      const b = e.target.closest('[data-year]'); if (b) { state.year = b.dataset.year; renderTimeline(); }
    });
    $('#tlRegionChips').addEventListener('click', e => {
      const b = e.target.closest('[data-tlregion]'); if (b) { state.tlRegion = b.dataset.tlregion; renderTimeline(); }
    });

    // checklist
    $('#marketChips').addEventListener('click', e => {
      const b = e.target.closest('[data-mk]'); if (!b) return;
      const id = b.dataset.mk, i = state.markets.indexOf(id);
      if (i >= 0) state.markets.splice(i, 1); else state.markets.push(id);
      save('cb:markets', state.markets); renderChecklist();
    });
    $('#categoryChips').addEventListener('click', e => {
      const b = e.target.closest('[data-ct]'); if (!b) return;
      const id = b.dataset.ct, i = state.cats.indexOf(id);
      if (i >= 0) state.cats.splice(i, 1); else state.cats.push(id);
      save('cb:cats', state.cats); renderChecklist();
    });
    $('#checklistBody').addEventListener('click', e => {
      const item = e.target.closest('[data-rule]'); if (item) toggleRule(item.dataset.rule);
    });
    $('#checkAll').addEventListener('click', () => {
      applicableRules().forEach(r => state.checks[r.id] = true);
      save('cb:checks', state.checks); renderChecklist(); toast('已全部标记完成');
    });
    $('#uncheckAll').addEventListener('click', () => {
      state.checks = {}; save('cb:checks', state.checks); renderChecklist(); toast('已重置勾选');
    });
    $('#clCsv').addEventListener('click', exportChecklistCsv);
    $('#clPrint').addEventListener('click', () => window.print());

    // topbar
    $('#exportBtn').addEventListener('click', exportAll);
    $('#themeBtn').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', state.theme);
      save('cb:theme', state.theme);
      toast(state.theme === 'dark' ? '已切换深色主题' : '已切换浅色主题');
    });

    window.addEventListener('hashchange', () => {
      const h = location.hash;
      if (h.indexOf('#/country/') === 0) {
        const id = h.replace('#/country/', '');
        if (country(id) && state.drawerId !== id) openDrawer(id);
      }
    });
  }

  /* ---------- init ---------- */
  function init() {
    state.checks = load('cb:checks', {});
    state.compare = load('cb:compare', state.compare);
    state.markets = load('cb:markets', state.markets);
    state.cats = load('cb:cats', state.cats);
    state.theme = load('cb:theme', 'dark');
    document.documentElement.setAttribute('data-theme', state.theme);

    $('#verDate').textContent = META.asOf;
    $('#metaDate').textContent = META.asOf;
    $('#metaCount').textContent = COUNTRIES.length;

    renderOverview();
    renderFilters();
    renderCountries();
    renderMatrix();
    renderTimeline();
    renderChecklist();
    renderAbout();
    bind();

    const h = location.hash;
    if (h.indexOf('#/country/') === 0) openDrawer(h.replace('#/country/', ''));
    else if (h.indexOf('#/') === 0) {
      const v = h.replace('#/', '');
      if (VIEWS.indexOf(v) >= 0) switchView(v, false);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
