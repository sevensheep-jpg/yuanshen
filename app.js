const map = new AMap.Map('map-container', {
    zoom: 16, center: [121.5375, 31.2315], viewMode: '2D'
});
const venueListDiv = document.getElementById('venue-list');
const startSelect = document.getElementById('start-select');
const endSelect = document.getElementById('end-select');
const routeBtn = document.getElementById('route-btn');

// 真实坐标（按你的要求不动）
const realCoords = {
    "G1": [121.535244, 31.230722], "G3": [121.536877, 31.233424], "G6": [121.538265, 31.230322],
    "V1": [121.535359, 31.230781], "V2": [121.537544, 31.232315], "V3": [121.538342, 31.231797],
    "V4": [121.537867, 31.229981], "V5": [121.538472, 31.231607]
};
// 图片改用仓库里真实存在的大图（& 写成 %26）
const venueImages = {
    "V1": ["images/venue_chang.png"],
    "V2": ["images/venue_gym_2.jpg"],
    "V3": ["images/venue_swim.png"],
    "V4": ["images/venue_tabletennis%26badminton.png"],
    "V5": ["images/venue_tennis2.png"]
};
const recommendGate = { "V1": "G1", "V2": "G3", "V3": "G6", "V4": "G6", "V5": "G6" };
const venueNames = { "V1": "体育场", "V2": "体育馆", "V3": "游泳馆", "V4": "乒羽中心", "V5": "网球中心" };
const gateNames = { "G1": "1号门 (源深路)", "G3": "3号门 (张杨路)", "G6": "6号门 (羽山路)" };

let currentRouteRenderer = null;
let currentInfoWindow = null;
let venuesFeaturesData = [];
let routesFeaturesData = [];
const iwFullContent = {};

// ---------- 距离 ----------
function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ---------- 定位推荐最近入口 ----------
function locateAndRecommendGate() {
    if (!navigator.geolocation) { console.warn("浏览器不支持定位"); return; }
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            const userLng = pos.coords.longitude;
            const userLat = pos.coords.latitude;
            let bestId = null, bestDist = Infinity;
            Object.keys(gateNames).forEach(gid => {
                const [lng, lat] = realCoords[gid];
                const d = haversineMeters(userLat, userLng, lat, lng);
                if (d < bestDist) { bestDist = d; bestId = gid; }
            });
            new AMap.Marker({
                position: [userLng, userLat], map: map, title: "我的位置",
                icon: new AMap.Icon({ size: new AMap.Size(28, 28), image: 'https://webapi.amap.com/theme/v1.3/markers/n/mark_b.png', imageSize: new AMap.Size(28, 28) }),
                offset: new AMap.Pixel(-14, -28)
            });
            startSelect.value = bestId;
            currentInfoWindow = new AMap.InfoWindow({
                isCustom: true, autoMove: true, offset: new AMap.Pixel(0, -35),
                content: `<div class="iw-content" style="min-width:220px">
                    <h3>📍 智能推荐入口</h3>
                    <div class="info-row">根据您的实时位置，最近的是 <strong>${gateNames[bestId]}</strong>（约 ${Math.round(bestDist)} 米），已自动设为起点。</div>
                </div>`
            });
            currentInfoWindow.open(map, [userLng, userLat]);
            map.setCenter([userLng, userLat]);
        },
        (err) => { console.warn("定位失败：", err.message); },
        { enableHighAccuracy: false, timeout: 8000 }
    );
}

// ---------- 严格匹配 QGIS 指引（from_id + to_id 都对上才返回） ----------
function findGuideText(startId, endId) {
    const hit = routesFeaturesData.find(f =>
        f.properties.from_id === startId && f.properties.to_id === endId
    );
    return hit ? (hit.properties.guide_text || "") : "";
}

// ---------- 路线规划：高德画线，QGIS 提供指引文字 ----------
function planRoute(startId, endId) {
    if (!startId || !endId) { alert("请选择起点和终点！"); return; }
    if (startId === endId) { alert("起点和终点不能是同一个地方哦！"); return; }
    if (currentRouteRenderer) { currentRouteRenderer.clear(); currentRouteRenderer = null; }

    const guide = findGuideText(startId, endId);

    const walking = new AMap.Walking({
        map: map, hideMarkers: true,
        lineOptions: { strokeColor: "#1e3a8a", strokeWeight: 6, strokeOpacity: 0.9, showDir: true, lineJoin: 'round' }
    });

    walking.search(realCoords[startId], realCoords[endId], (status) => {
        if (status === 'complete') {
            currentRouteRenderer = walking;
            map.setFitView(null, false, [100, 100, 100, 100]);

            if (guide) {
                // 指引弹窗也走最小化体系，存进 iwFullContent，用 route 作为 id
                const routeKey = 'route_' + startId + '_' + endId;
                const full = `
                    <button class="iw-min-btn" onclick="minimizeInfoWindow('${routeKey}')" title="最小化">—</button>
                    <h3>🚶 园区步行指引</h3>
                    <div class="info-row">${guide}</div>
                `;
                iwFullContent[routeKey] = full;

                currentInfoWindow = new AMap.InfoWindow({
                    isCustom: true, autoMove: true, offset: new AMap.Pixel(0, -35),
                    content: `<div class="iw-content">${full}</div>`
                });
                currentInfoWindow.open(map, realCoords[startId]);
            }
        } else {
            alert("高德暂未收录这条路线，请更换起点或终点。");
        }
    });
}


routeBtn.onclick = () => { planRoute(startSelect.value, endSelect.value); };

// ---------- 信息窗（带最小化） ----------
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
    const full = `
        <button class="iw-min-btn" onclick="minimizeInfoWindow('${id}')" title="最小化">—</button>
        <h3>${props.name || '未知'}</h3>
        ${imgHtml}
        <div class="info-row"><strong>类型</strong>${props.sport_types || '暂无'}</div>
        <div class="info-row"><strong>楼层信息</strong>${props.floor_info || '暂无'}</div>
        <div class="switch-zone"><p>从这里去其他场馆：</p>${switchButtons}</div>
    `;
    iwFullContent[id] = full;
    return `<div class="iw-content">${full}</div>`;
}

window.minimizeInfoWindow = function(key) {
    if (!currentInfoWindow) return;
    const label = venueNames[key] || '园区指引';
    currentInfoWindow.setContent(
        `<div class="iw-collapsed" onclick="restoreInfoWindow('${key}')">🏟️ ${label}　点击展开</div>`
    );
};

window.restoreInfoWindow = function(key) {
    if (!currentInfoWindow) return;
    currentInfoWindow.setContent(
        `<div class="iw-content">${iwFullContent[key] || ''}</div>`
    );
};

window.quickNavigate = function(fromId, toId) {
    startSelect.value = fromId;
    endSelect.value = toId;
    planRoute(fromId, toId);
};

function openVenueInfo(id, props) {
    currentInfoWindow = new AMap.InfoWindow({
        isCustom: true, autoMove: true, offset: new AMap.Pixel(0, -35),
        content: createInfoWindowHTML(id, props)
    });
    currentInfoWindow.open(map, realCoords[id]);
}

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
        marker.on('click', () => {
            openVenueInfo(id, props);
            startSelect.value = id;
        });
    });
}

// ---------- 面板折叠 ----------
function togglePanel(panelId) {
    const panel = document.getElementById(panelId);
    const dock = document.getElementById(panelId + '-dock');
    panel.classList.toggle('closed');
    if (dock) dock.classList.toggle('show');
}
document.querySelectorAll('.collapse-btn').forEach(btn => {
    btn.onclick = () => togglePanel(btn.dataset.target);
});
document.querySelectorAll('.dock').forEach(dock => {
    dock.onclick = () => togglePanel(dock.dataset.target);
});

// ---------- 加载数据 ----------
async function loadData() {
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
                openVenueInfo(id, props);
                map.setCenter(realCoords[id]);
                startSelect.value = id;
            };
            venueListDiv.appendChild(listItem);
        });

        const routeRes = await fetch('./routes.json');
        routesFeaturesData = (await routeRes.json()).features;

        const locateBtn = document.getElementById('locate-btn');
        if (locateBtn) locateBtn.onclick = () => locateAndRecommendGate();

        locateAndRecommendGate();
    } catch (error) {
        console.error("加载失败:", error);
    }
}
loadData();
