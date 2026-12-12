const map = new AMap.Map('map-container', {
    zoom: 16, center: [121.5375, 31.2315], viewMode: '2D'
});

const venueListDiv = document.getElementById('venue-list');
const startSelect = document.getElementById('start-select');
const endSelect = document.getElementById('end-select');
const routeBtn = document.getElementById('route-btn');

// 真实的坐标、图片、推荐大门字典
const realCoords = {
    "G1": [121.535244, 31.230722], "G3": [121.536877, 31.233424], "G6": [121.538265, 31.230322], 
    "V1": [121.535359, 31.230781], "V2": [121.537544, 31.232315], "V3": [121.538342, 31.231797], 
    "V4": [121.537867, 31.229981], "V5": [121.538472, 31.231607]
};

const venueImages = {
    "V1": ["images/venue_chang.png"], // 体育场
    "V2": ["images/venue_gym_2.jpg", "images/venue_gym_exterior.png"], // 体育馆
    "V3": ["images/venue_swim_entrance.jpg", "images/venue_swim.png"], // 游泳馆
    "V4": ["images/venue_table&badminton.png", "images/venue_tabletennis&badminton.png"], // 乒羽中心
    "V5": ["images/venue_tennis.png", "images/venue_tennis2.png"] // 网球中心
};

const recommendGate = { "V1": "G1", "V2": "G3", "V3": "G6", "V4": "G6", "V5": "G6" };
const venueNames = { "V1": "体育场", "V2": "体育馆", "V3": "游泳馆", "V4": "乒羽中心", "V5": "网球中心" };

let currentRouteRenderer = null;
let venuesFeaturesData = [];

// 路线规划 (传入起点 ID 和终点 ID)
function planRoute(startId, endId) {
    if (!startId || !endId) {
        alert("请选择起点和终点！");
        return;
    }
    if (startId === endId) {
        alert("起点和终点不能是同一个地方哦！");
        return;
    }

    if (currentRouteRenderer) currentRouteRenderer.clear(); 

    const walking = new AMap.Walking({ 
        map: map, 
        hideMarkers: true,
        lineOptions: {
            strokeColor: "#1e3a8a", strokeWeight: 6, strokeOpacity: 0.9, showDir: true, lineJoin: 'round'
        }
    });
    
    walking.search(realCoords[startId], realCoords[endId], (status, result) => {
        if (status === 'complete') {
            currentRouteRenderer = walking;
            // 自动调整视野，让起点和终点都在屏幕里
            map.setFitView(null, false, [100, 100, 100, 100]);
        } else {
            alert("高德无法规划这条内部路线，换个起点试试？");
        }
    });
}

// 底部控制台按钮点击事件
routeBtn.onclick = () => {
    planRoute(startSelect.value, endSelect.value);
};

// 生成悬浮窗 HTML (包含去其他场馆的快切按钮)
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

    return `
        <div class="iw-content">
            <h3>${props.name || '未知'}</h3>
            ${imgHtml}
            <div class="info-row"><strong>类型</strong>${props.sport_types || '暂无'}</div>
            <div class="info-row"><strong>楼层信息</strong>${props.floor_info || '暂无'}</div>
            <div class="switch-zone">
                <p>从这里去其他场馆：</p>
                ${switchButtons}
            </div>
        </div>
    `;
}

// 悬浮窗内的快捷导航
window.quickNavigate = function(fromId, toId) {
    // 同步更新底部控制台的下拉框
    startSelect.value = fromId;
    endSelect.value = toId;
    planRoute(fromId, toId);
};

// 渲染地图上的标记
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
            const iw = new AMap.InfoWindow({
                isCustom: true, content: createInfoWindowHTML(id, props),
                offset: new AMap.Pixel(0, -35), autoMove: true
            });
            iw.open(map, realCoords[id]);
            // 点击场馆时，自动把底部起点设为该场馆
            startSelect.value = id;
        });
    });
}

// 加载数据并渲染左侧列表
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
                
                const iw = new AMap.InfoWindow({
                    isCustom: true, content: createInfoWindowHTML(id, props),
                    offset: new AMap.Pixel(0, -35), autoMove: true
                });
                iw.open(map, realCoords[id]);
                map.setCenter(realCoords[id]);
                startSelect.value = id; // 自动设起点
            };
            venueListDiv.appendChild(listItem);
        });
    } catch (error) {
        console.error("加载失败:", error);
    }
}

loadData();
