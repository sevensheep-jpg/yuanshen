const map = new AMap.Map('map-container', {
    zoom: 16, center: [121.5375, 31.2315], viewMode: '2D'
});

const venueListDiv = document.getElementById('venue-list');
const startSelect = document.getElementById('start-select');
const endSelect = document.getElementById('end-select');
const routeBtn = document.getElementById('route-btn');
const stopFollowBtn = document.getElementById('stop-follow-btn');

// 真实坐标（保持不动）
const realCoords = {
    "G1": [121.535244, 31.230722], "G3": [121.536877, 31.233424], "G6": [121.538265, 31.230322],
    "V1": [121.535359, 31.230781], "V2": [121.537544, 31.232315], "V3": [121.538342, 31.231797],
    "V4": [121.537867, 31.229981], "V5": [121.538472, 31.231607]
};
const venueImages = {
    "V1": ["images/venue_chang.png"], // 体育场
    "V2": ["images/venue_gym_2.jpg", "images/venue_gym_exterior.png"], // 体育馆
    "V3": ["images/venue_swim_entrance.jpg", "images/venue_swim.png"], // 游泳馆
    "V4": ["images/venue_table%26badminton.png", "images/venue_tabletennis%26badminton.png"], // 乒羽中心
    "V5": ["images/venue_tennis.png", "images/venue_tennis2.png"] // 网球中心
};
const recommendGate = { "V1": "G1", "V2": "G3", "V3": "G6", "V4": "G6", "V5": "G6" };
const venueNames = { "V1": "体育场", "V2": "体育馆", "V3": "游泳馆", "V4": "乒羽中心", "V5": "网球中心" };
const todayNotices = {
    "V2": "场地提示：体育馆二层羽毛球场 3号、4号场地今日包场，散客请前往其他场地。",
    "V3": "紧急通知：今日下午 14:00-17:00 游泳馆设备检修暂停开放，请前往其他场馆。"
};
let currentRouteRenderer = null;
let venuesFeaturesData = [];
let routeLines = [];          // 高德返回的路线折线点，用于偏离判定
let currentGuide = "";        // 当前指引文字
let currentInfoWindow = null; // 指引悬浮窗
let guideCollapsed = false;

// —— 实时跟随状态 ——
let watchId = null;
let myMarker = null;
let targetCoord = null;
let arrived = false;
let lastWarnText = "";

// ---------- 工具：两点距离（米，Haversine） ----------
function haversine(a, b) {
    const R = 6371000;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(b[1] - a[1]);
    const dLng = toRad(b[0] - a[0]);
    const s = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
}

// 点到折线的最近距离（米），用于偏离判定
function distToPolyline(p, line) {
    let min = Infinity;
    for (let i = 0; i < line.length - 1; i++) {
        min = Math.min(min, pointToSeg(p, line[i], line[i + 1]));
    }
    return min;
}
function pointToSeg(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return haversine(p, a);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return haversine(p, [a[0] + t * dx, a[1] + t * dy]);
}

// ---------- 读取 routes.json，严格 from_id + to_id 匹配 ----------
let routesData = [];
async function loadRoutes() {
    try {
        const res = await fetch('./data/routes.json');
        routesData = await res.json();
        if (!Array.isArray(routesData)) routesData = routesData.features || [];
    } catch (e) {
        console.warn("routes.json 加载失败，使用空指引", e);
        routesData = [];
    }
}
function findGuideText(startId, endId) {
    const hit = routesData.find(f => {
        const p = f.properties || f;
        return p.from_id === startId && p.to_id === endId;
    });
    return hit ? (hit.properties?.guide_text || hit.guide_text || "") : "";
}

// ---------- 指引悬浮窗（可最小化） ----------
function showGuideWindow(guide, coord) {
    closeGuideWindow();
    if (!guide) return;
    currentGuide = guide;
    guideCollapsed = false;
    currentInfoWindow = new AMap.InfoWindow({
        isCustom: true, autoMove: true, offset: new AMap.Pixel(0, -35),
        content: buildGuideHTML(guide, false)
    });
    currentInfoWindow.open(map, coord);
}
function buildGuideHTML(text, collapsed) {
    if (collapsed) {
        return `<div class="iw-collapsed" onclick="window.restoreGuide()">🧭 园区指引（点我展开）</div>`;
    }
    return `<div class="iw-content guide-box">
        <div class="guide-head">
            <h3>🚶 园区步行指引</h3>
            <button class="iw-min-btn" onclick="window.minimizeGuide()">—</button>
        </div>
        <div class="info-row">${text}</div>
    </div>`;
}
window.minimizeGuide = function () {
    if (!currentInfoWindow || !currentGuide) return;
    guideCollapsed = true;
    currentInfoWindow.setContent(buildGuideHTML(currentGuide, true));
};
window.restoreGuide = function () {
    if (!currentInfoWindow || !currentGuide) return;
    guideCollapsed = false;
    currentInfoWindow.setContent(buildGuideHTML(currentGuide, false));
};
function closeGuideWindow() {
    if (currentInfoWindow) { currentInfoWindow.close(); currentInfoWindow = null; }
    currentGuide = ""; guideCollapsed = false;
}

// ---------- 实时跟随 ----------
function startFollow(destCoord) {
    stopFollow();
    if (!navigator.geolocation) {
        alert("当前浏览器不支持定位，仅展示规划路线。");
        return;
    }
    targetCoord = destCoord;
    arrived = false;
    lastWarnText = "";

    myMarker = new AMap.Marker({
        position: destCoord, map: map,
        icon: new AMap.Icon({
            size: new AMap.Size(24, 24),
            image: 'https://webapi.amap.com/theme/v1.3/markers/n/mark_b.png',
            imageSize: new AMap.Size(24, 24)
        }),
        offset: new AMap.Pixel(-12, -12),
        title: "我的位置"
    });

    watchId = navigator.geolocation.watchPosition(
        pos => {
            const cur = [pos.coords.longitude, pos.coords.latitude];
            myMarker.setPosition(cur);
            map.panTo(cur);

            const remain = targetCoord ? haversine(cur, targetCoord) : 0;
            // 到达判定
            if (!arrived && remain < 30) {
                arrived = true;
                flashStatus(`🎉 已到达！剩余约 ${Math.round(remain)} 米`);
                stopFollow();
                return;
            }
            // 偏离判定：取整段折线到当前点的最短距离
            const nearest = routeLines.length
                ? Math.min(...routeLines.map(line => distToPolyline(cur, line)))
                : 0;
            if (nearest > 80 && !arrived) {
                flashStatus(`⚠️ 已偏离路线约 ${Math.round(nearest)} 米，请回到主路。剩余约 ${Math.round(remain)} 米`);
            } else {
                flashStatus(`📍 正在跟随，剩余约 ${Math.round(remain)} 米`);
            }
        },
        err => console.warn("定位失败：", err.message),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    stopFollowBtn.style.display = "inline-block";
}
function stopFollow() {
    if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (myMarker) { myMarker.setMap(null); myMarker = null; }
    stopFollowBtn.style.display = "none";
}
// 临时状态条（复用指引框提示距离/偏离），不重复刷屏
function flashStatus(text) {
    if (text === lastWarnText) return;
    lastWarnText = text;
    if (currentInfoWindow && guideCollapsed) return; // 折叠时不打扰
    if (!currentInfoWindow) {
        currentGuide = text;
        currentInfoWindow = new AMap.InfoWindow({
            isCustom: true, autoMove: true, offset: new AMap.Pixel(0, -35),
            content: `<div class="iw-content guide-box"><div class="info-row">${text}</div></div>`
        });
        if (targetCoord) currentInfoWindow.open(map, targetCoord);
    } else {
        currentInfoWindow.setContent(`<div class="iw-content guide-box"><div class="info-row">${text}</div></div>`);
    }
}
stopFollowBtn.onclick = stopFollow;

// ---------- 路线规划 ----------
function planRoute(startId, endId) {
    if (!startId || !endId) { alert("请选择起点和终点！"); return; }
    if (startId === endId) { alert("起点和终点不能是同一个地方哦！"); return; }
    stopFollow();
    closeGuideWindow();
    if (currentRouteRenderer) { currentRouteRenderer.clear(); currentRouteRenderer = null; }
    routeLines = [];

    const guide = findGuideText(startId, endId);

    const walking = new AMap.Walking({
        map: map, hideMarkers: true,
        lineOptions: { strokeColor: "#1e3a8a", strokeWeight: 6, strokeOpacity: 0.9, showDir: true, lineJoin: 'round' }
    });
    walking.search(realCoords[startId], realCoords[endId], (status, result) => {
        if (status === 'complete') {
            currentRouteRenderer = walking;
            // 抓取路线折线点供偏离判定
            try {
                const routes = result.routes || [];
                routes.forEach(r => {
                    r.steps.forEach(s => {
                        if (s.path) routeLines.push(s.path.map(p => [p.lng, p.lat]));
                    });
                });
            } catch (e) { console.warn("路线折线解析失败", e); }

            map.setFitView(null, false, [100, 100, 100, 100]);

            if (guide) showGuideWindow(guide, realCoords[startId]);

            // 开始实时跟随到终点
            startFollow(realCoords[endId]);
        } else {
            alert("高德暂未收录这条路线，请更换起点或终点。");
        }
    });
}
routeBtn.onclick = () => planRoute(startSelect.value, endSelect.value);

// ---------- 悬浮窗 HTML（场馆，可最小化） ----------
function createInfoWindowHTML(id, props) {
    const imgs = venueImages[id] || [];
    let imgHtml = imgs.length > 0 ? `<div class="venue-gallery">` : '';
    imgs.forEach(img => { imgHtml += `<img src="${img}" onclick="window.open(this.src)">`; });
    if (imgs.length > 0) imgHtml += `</div>`;

    let switchButtons = '';
    Object.keys(venueNames).forEach(targetId => {
        if (targetId !== id) {
            switchButtons += `<button class="switch-btn" onclick="quickNavigate('${id}', '${targetId}')">去 ${venueNames[targetId]}</button>`;
        }
    });

    // 获取当前场馆的特情公告，如果没有则留空
    const notice = todayNotices[id] || '';
    const noticeHtml = notice ? `<div class="warn-notice">${notice}</div>` : '';

    return `
        <div class="iw-content">
            <div class="guide-head">
                <h3>${props.name || '未知'}</h3>
                <button class="iw-min-btn" onclick="window.minimizeVenue()">—</button>
            </div>
            ${noticeHtml}  <!-- 把公告放在最上面，第一眼就能看到 -->
            ${imgHtml}
            <div class="info-row"><strong>类型</strong>${props.sport_types || '暂无'}</div>
            <div class="info-row"><strong>楼层信息</strong>${props.floor_info || '暂无'}</div>
            <div class="switch-zone"><p>从这里去其他场馆：</p>${switchButtons}</div>
        </div>`;
}
let venueWindow = null;
window.minimizeVenue = function () { if (venueWindow) venueWindow.close(); };

window.quickNavigate = function (fromId, toId) {
    startSelect.value = fromId;
    endSelect.value = toId;
    planRoute(fromId, toId);
};

function openVenueWindow(id, props) {
    if (venueWindow) venueWindow.close();
    venueWindow = new AMap.InfoWindow({
        isCustom: true, content: createInfoWindowHTML(id, props),
        offset: new AMap.Pixel(0, -35), autoMove: true
    });
    venueWindow.open(map, realCoords[id]);
}

// ---------- 标记与列表 ----------
function renderMarkersOnly() {
    venuesFeaturesData.forEach(feature => {
        const props = feature.properties;
        const id = props.id || props.fid;
        if (!id.startsWith('V')) return;
        const marker = new AMap.Marker({
            position: realCoords[id], map: map, title: props.name,
            icon: new AMap.Icon({ size: new AMap.Size(32, 32), image: 'https://webapi.amap.com/theme/v1.3/markers/n/mark_r.png', imageSize: new AMap.Size(32, 32) }),
            offset: new AMap.Pixel(-16, -32)
        });
        marker.on('click', () => { openVenueWindow(id, props); startSelect.value = id; });
    });
}

async function loadData() {
    await loadRoutes();
    try {
        const res = await fetch('./data/venues.json');
        const data = await res.json();
        venuesFeaturesData = data.features;
        renderMarkersOnly();
        data.features.forEach(feature => {
            const props = feature.properties;
            const id = props.id || props.fid;
            if (!id.startsWith('V')) return;
            const listItem = document.createElement('div');
            listItem.className = 'venue-item';
            listItem.innerHTML = `<span>${props.name}</span><span class="tag">${props.sport_types || '场馆'}</span>`;
            listItem.onclick = () => {
                document.querySelectorAll('.venue-item').forEach(el => el.classList.remove('active'));
                listItem.classList.add('active');
                openVenueWindow(id, props);
                map.setCenter(realCoords[id]);
                startSelect.value = id;
            };
            venueListDiv.appendChild(listItem);
        });
    } catch (error) {
        console.error("加载失败:", error);
    }
}
loadData();
