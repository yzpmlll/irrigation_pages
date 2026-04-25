<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { Chart, registerables } from 'chart.js'
import axios from 'axios'
Chart.register(...registerables)

// 传感器数据
const temperature = ref<number>(0)
const humidity = ref<number>(0)
const soilHumidity = ref<number>(0)
const co2 = ref<number>(0)
const lightIntensity = ref<number>(0)
const windSpeed = ref<number>(0)

// LSTM 预测
const predictedSoilHum = ref<number>(0)
const tomorrowWaterNeed = ref<number>(0)

// 计算结果
const et0 = ref<number>(4.2)
const etc = ref<number>(5.1)
const irrigationRecommend = ref<number>(8)

// ===================== 设备状态（和你数据库字段一一对应） =====================
const device = ref({
  id: 1,
  mode: 0,            // 0=手动 1=自动（按你数据库的定义！）
  light: 0,
  fan: 0,
  humidifier: 0,
  waterPump: 0,
  alarm: 0
})

// 阈值
const tempThreshold = ref<number>(35)
const humidityThreshold = ref<number>(50)
const co2Threshold = ref<number>(1000)
const soilThreshold = ref<number>(40)

// 定时器引用（用于 onUnmounted 清理，防止内存泄漏）
let timerEnv: ReturnType<typeof setInterval>
let timerLstm: ReturnType<typeof setInterval>
let timerDevice: ReturnType<typeof setInterval>

// 图表 refs
const soilChartRef = ref<HTMLCanvasElement | null>(null)
const tempHumChartRef = ref<HTMLCanvasElement | null>(null)
const irrigationChartRef = ref<HTMLCanvasElement | null>(null)

// ===================== 1. 读取环境数据 =====================
const getEnvData = async () => {
  try {
    const res = await axios.get("http://localhost:8088/api/env/latest")
    const d = res.data
    temperature.value = d.temperature
    humidity.value = d.humidity
    soilHumidity.value = d.soilMoisture
    co2.value = d.co2
    lightIntensity.value = d.lightIntensity
    windSpeed.value = d.windSpeed
  } catch (e) { console.error("环境数据失败", e) }
}

// ===================== 2. 【关键】从数据库读取真实状态 =====================
const loadDeviceFromDB = async () => {
  try {
    const res = await axios.get("http://localhost:8088/api/device/status")
    // 强制用数据库数据覆盖前端，杜绝前端乱渲染
    device.value = {
      id: res.data.id,
      mode: res.data.mode,
      light: res.data.light,
      fan: res.data.fan,
      humidifier: res.data.humidifier,
      waterPump: res.data.waterPump,
      alarm: res.data.alarm
    }
    console.log("设备状态已同步：", device.value)
  } catch (e) { console.error("设备状态读取失败", e) }
}

// ===================== 3. 【关键】更新到数据库 =====================
const updateDeviceToDB = async () => {
  try {
    await axios.post("http://localhost:8088/api/device/update", device.value)
    console.log("设备状态已更新到数据库：", device.value)
  } catch (e) { console.error("更新失败", e) }
}

// ===================== 4. 【关键】手动切换开关（适配你的数据库定义） =====================
const toggleDevice = (key: 'light' | 'fan' | 'humidifier' | 'waterPump' | 'alarm') => {
  // 你的数据库定义：mode=0 才是手动模式！
  if (device.value.mode !== 0) {
    console.log("当前是自动模式，无法手动控制")
    return
  }
  // 切换状态：0变1，1变0
  device.value[key] = device.value[key] === 1 ? 0 : 1
  // 同步到数据库
  updateDeviceToDB()
}

// ===================== 5. 【关键】切换模式（适配你的数据库定义） =====================
const toggleMode = () => {
  // 你的数据库定义：0=手动 1=自动，互相切换
  device.value.mode = device.value.mode === 0 ? 1 : 0
  // 立刻同步到数据库
  updateDeviceToDB()
}

// ===================== 6. 读取 LSTM 预测 =====================
const getLstm = async () => {
  try {
    const r = await axios.get("http://localhost:8088/api/lstm/latest")
    predictedSoilHum.value = r.data.predictSoilMoisture
    tomorrowWaterNeed.value = r.data.predictWaterDemand
  } catch (e) {}
}

// ===================== 生命周期 =====================
onMounted(async () => {
  // 【关键】页面一加载，先读数据库状态！
  await loadDeviceFromDB()
  getEnvData()
  getLstm()

  // 定时刷新数据（保存引用，onUnmounted 时清理）
  timerEnv    = setInterval(getEnvData, 10000)
  timerLstm   = setInterval(getLstm, 10000)
  timerDevice = setInterval(loadDeviceFromDB, 3000) // 每3秒同步一次数据库状态

  // 图表初始化（不变）
  new Chart(soilChartRef.value!, {
    type: 'line',
    data: {
      labels: ['第1天', '第2天', '第3天', '第4天', '第5天', '第6天', '第7天'],
      datasets: [{ label: '土壤湿度 %', data: [55, 58, 62, 59, 65, 63, 65], borderColor: '#4caf50', backgroundColor: 'rgba(76,175,80,0.12)', tension: 0.4, fill: true }]
    },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { min: 40, max: 80 } } }
  })

  new Chart(tempHumChartRef.value!, {
    type: 'line',
    data: {
      labels: ['00:00','04:00','08:00','12:00','16:00','20:00'],
      datasets: [
        { label: '温度℃', data: [20,18,22,28,32,27], borderColor: '#f44336', yAxisID: 'yT' },
        { label: '湿度%', data: [70,75,65,55,50,60], borderColor: '#2196f3', yAxisID: 'yH' }
      ]
    },
    options: { responsive: true, scales: { yT: { position: 'left' }, yH: { position: 'right', grid: { drawOnChartArea: false } } } }
  })

  new Chart(irrigationChartRef.value!, {
    type: 'bar',
    data: {
      labels: ['周一','周二','周三','周四','周五','周六','周日'],
      datasets: [{ label: '灌溉量', data: [5,0,8,0,6,0,8], backgroundColor: 'rgba(33,150,243,0.65)' }]
    },
    options: { responsive: true, plugins: { legend: { display: false } } }
  })
})

onUnmounted(() => {
  clearInterval(timerEnv)
  clearInterval(timerLstm)
  clearInterval(timerDevice)
})
</script>

<template>
  <div class="app-wrapper">
    <div class="app-title">智能农业控制</div>

    <!-- 传感器卡片 2×3 -->
    <div class="sensor-grid">
      <div class="card sensor-card">
        <span class="s-name">温度</span>
        <div class="s-body"><span class="s-icon">🌡️</span><span class="s-value">{{ temperature }} ℃</span></div>
      </div>
      <div class="card sensor-card">
        <span class="s-name">湿度</span>
        <div class="s-body"><span class="s-icon">💧</span><span class="s-value">{{ humidity }} %</span></div>
      </div>
      <div class="card sensor-card">
        <span class="s-name">土壤湿度</span>
        <div class="s-body"><span class="s-icon">🌱</span><span class="s-value">{{ soilHumidity }} %</span></div>
      </div>
      <div class="card sensor-card">
        <span class="s-name">二氧化碳</span>
        <div class="s-body"><span class="s-icon">☁️</span><span class="s-value">{{ co2 }} ppm</span></div>
      </div>
      <div class="card sensor-card">
        <span class="s-name">光照强度</span>
        <div class="s-body"><span class="s-icon">☀️</span><span class="s-value">{{ lightIntensity }} lux</span></div>
      </div>
      <div class="card sensor-card">
        <span class="s-name">风速</span>
        <div class="s-body"><span class="s-icon">🌬️</span><span class="s-value">{{ windSpeed }} m/s</span></div>
      </div>
    </div>

    <!-- 模式选择卡片（适配你的数据库定义） -->
    <div class="card mode-card">
      <div class="mode-left">
        <span class="mode-icon">🌸</span>
        <span class="mode-name">控制模式</span>
      </div>
      <div class="mode-right">
        <span class="mode-text" :class="{ manual: device.mode === 0 }">
          {{ device.mode === 0 ? '手动' : '自动' }}
        </span>
        <div class="toggle" :class="{ on: device.mode === 0 }" @click="toggleMode">
          <div class="toggle-thumb"></div>
        </div>
      </div>
    </div>

    <!-- 设备控制 2×2 + 1（适配你的数据库定义） -->
    <div class="device-grid">
      <div class="card device-card">
        <div class="d-top"><span class="d-icon">💡</span><span class="d-label">灯光</span></div>
        <div 
          class="toggle" 
          :class="{ 
            on: device.light === 1, 
            disabled: device.mode !== 0 
          }" 
          @click="toggleDevice('light')"
        >
          <div class="toggle-thumb"></div>
        </div>
      </div>
      <div class="card device-card">
        <div class="d-top"><span class="d-icon">🌀</span><span class="d-label">风扇</span></div>
        <div 
          class="toggle" 
          :class="{ 
            on: device.fan === 1, 
            disabled: device.mode !== 0 
          }" 
          @click="toggleDevice('fan')"
        >
          <div class="toggle-thumb"></div>
        </div>
      </div>
      <div class="card device-card">
        <div class="d-top"><span class="d-icon">💦</span><span class="d-label">加湿</span></div>
        <div 
          class="toggle" 
          :class="{ 
            on: device.humidifier === 1, 
            disabled: device.mode !== 0 
          }" 
          @click="toggleDevice('humidifier')"
        >
          <div class="toggle-thumb"></div>
        </div>
      </div>
      <div class="card device-card">
        <div class="d-top"><span class="d-icon">🚰</span><span class="d-label">水泵</span></div>
        <div 
          class="toggle" 
          :class="{ 
            on: device.waterPump === 1, 
            disabled: device.mode !== 0 
          }" 
          @click="toggleDevice('waterPump')"
        >
          <div class="toggle-thumb"></div>
        </div>
      </div>
      <div class="card device-card device-full">
        <div class="d-top"><span class="d-icon">🔔</span><span class="d-label">报警</span></div>
        <div 
          class="toggle" 
          :class="{ 
            on: device.alarm === 1, 
            disabled: device.mode !== 0 
          }" 
          @click="toggleDevice('alarm')"
        >
          <div class="toggle-thumb"></div>
        </div>
      </div>
    </div>

    <!-- 计算结果 -->
    <div class="card calc-card">
      <div class="section-title">📊 数据计算</div>
      <div class="calc-grid">
        <div class="calc-item">
          <span class="calc-label">蒸散量 ET₀</span>
          <span class="calc-value">{{ et0 }} <small>mm/d</small></span>
        </div>
        <div class="calc-item">
          <span class="calc-label">作物需水量 ETc</span>
          <span class="calc-value">{{ etc }} <small>mm/d</small></span>
        </div>
        <div class="calc-item calc-full">
          <span class="calc-label">建议灌溉量</span>
          <span class="calc-value highlight">{{ irrigationRecommend }} <small>L/m²</small></span>
        </div>
      </div>
    </div>

    <!-- LSTM 预测 -->
    <div class="card lstm-card">
      <div class="section-title">🤖 LSTM 预测</div>
      <div class="lstm-grid">
        <div class="lstm-item">
          <span class="lstm-label">未来土壤湿度预测</span>
          <span class="lstm-value">{{ predictedSoilHum }}<small>%</small></span>
        </div>
        <div class="lstm-item">
          <span class="lstm-label">明日需水预测</span>
          <span class="lstm-value">{{ tomorrowWaterNeed }}<small>mm/d</small></span>
        </div>
      </div>
    </div>

    <!-- 图表区 -->
    <div class="charts-section">
      <div class="card chart-card">
        <div class="chart-title">🌱 土壤湿度变化曲线</div>
        <canvas ref="soilChartRef"></canvas>
      </div>
      <div class="card chart-card">
        <div class="chart-title">🌡️ 温湿度曲线</div>
        <canvas ref="tempHumChartRef"></canvas>
      </div>
      <div class="card chart-card">
        <div class="chart-title">💧 灌溉记录</div>
        <canvas ref="irrigationChartRef"></canvas>
      </div>
    </div>

    <!-- 手动阈值设置区 -->
    <div class="threshold-section">
      <div class="t-card">
        <div class="t-header"><span class="t-label">温度阈值</span><span class="t-val">{{ tempThreshold }}</span></div>
        <input type="range" v-model.number="tempThreshold" min="0" max="50" class="slider" />
      </div>
      <div class="t-card">
        <div class="t-header"><span class="t-label">湿度阈值</span><span class="t-val">{{ humidityThreshold }}</span></div>
        <input type="range" v-model.number="humidityThreshold" min="0" max="100" class="slider" />
      </div>
      <div class="t-card">
        <div class="t-header"><span class="t-label">二氧化碳阈值</span><span class="t-val">{{ co2Threshold }}</span></div>
        <input type="range" v-model.number="co2Threshold" min="0" max="2000" class="slider" />
      </div>
      <div class="t-card">
        <div class="t-header"><span class="t-label">土壤湿度阈值</span><span class="t-val">{{ soilThreshold }}</span></div>
        <input type="range" v-model.number="soilThreshold" min="0" max="100" class="slider" />
      </div>
    </div>
  </div>
</template>

<style scoped>
* { box-sizing: border-box; margin: 0; padding: 0; }
.app-wrapper {
  max-width: 420px;
  margin: 0 auto;
  min-height: 100vh;
  font-family: 'PingFang SC', 'Helvetica Neue', Arial, sans-serif;
  background: linear-gradient(180deg, #d0eaff 0%, #b8ddb0 60%, #7ab870 100%);
  padding: 0 0 2rem;
}
.app-title {
  text-align: center;
  font-size: 1rem;
  color: #333;
  padding: 1rem 0 0.6rem;
  letter-spacing: 0.05em;
}
.card {
  background: rgba(255, 255, 255, 0.78);
  backdrop-filter: blur(8px);
  border-radius: 16px;
  box-shadow: 0 2px 12px rgba(0,0,0,0.08);
}
.sensor-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
  padding: 0 0.9rem;
  margin-bottom: 0.6rem;
}
.sensor-card {
  padding: 0.75rem 0.9rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.s-name { font-size: 0.72rem; color: #888; }
.s-body { display: flex; align-items: center; gap: 0.5rem; }
.s-icon { font-size: 1.5rem; }
.s-value { font-size: 1.25rem; font-weight: 600; color: #222; }
.mode-card {
  margin: 0 0.9rem 0.6rem;
  padding: 0.75rem 1rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.mode-left { display: flex; align-items: center; gap: 0.5rem; }
.mode-icon { font-size: 1.5rem; }
.mode-name { font-size: 0.85rem; color: #555; }
.mode-right { display: flex; align-items: center; gap: 0.6rem; }
.mode-text { font-size: 0.95rem; font-weight: 600; color: #43a047; }
.mode-text.manual { color: #e57373; }
.device-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
  padding: 0 0.9rem;
  margin-bottom: 0.6rem;
}
.device-card {
  padding: 0.75rem 0.9rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.device-full { grid-column: 1 / -1; }
.d-top { display: flex; align-items: center; gap: 0.45rem; }
.d-icon { font-size: 1.4rem; }
.d-label { font-size: 0.8rem; color: #555; }

.toggle {
  width: 42px; height: 24px;
  border-radius: 12px;
  background: #d0d0d0;
  position: relative;
  cursor: pointer;
  transition: background 0.25s;
  flex-shrink: 0;
}
.toggle.on { background: #4caf50; }
.toggle.disabled {
  opacity: 0.5;
  cursor: not-allowed;
  pointer-events: none;
}
.toggle-thumb {
  width: 20px; height: 20px;
  border-radius: 50%;
  background: #fff;
  position: absolute;
  top: 2px; left: 2px;
  transition: left 0.25s;
  box-shadow: 0 1px 4px rgba(0,0,0,0.25);
}
.toggle.on .toggle-thumb { left: 20px; }

.calc-card {
  margin: 0 0.9rem 0.6rem;
  padding: 0.85rem 1rem;
}
.section-title {
  font-size: 0.88rem;
  font-weight: 700;
  color: #333;
  margin-bottom: 0.65rem;
}
.calc-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}
.calc-item {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  background: #f5f9f5;
  border-radius: 10px;
  padding: 0.5rem 0.65rem;
}
.calc-full { grid-column: 1 / -1; }
.calc-label { font-size: 0.72rem; color: #888; }
.calc-value { font-size: 1.1rem; font-weight: 700; color: #2e7d32; }
.calc-value.highlight { color: #1565c0; font-size: 1.2rem; }
.calc-value small { font-size: 0.68rem; font-weight: 400; color: #888; margin-left: 2px; }
.lstm-card {
  margin: 0 0.9rem 0.6rem;
  padding: 0.85rem 1rem;
}
.lstm-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}
.lstm-item {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  background: linear-gradient(135deg, #e8f5e9, #e3f2fd);
  border-radius: 10px;
  padding: 0.55rem 0.65rem;
}
.lstm-label { font-size: 0.7rem; color: #555; }
.lstm-value { font-size: 1.15rem; font-weight: 700; color: #1565c0; }
.lstm-value small { font-size: 0.68rem; font-weight: 400; color: #888; margin-left: 2px; }
.charts-section {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  padding: 0 0.9rem;
  margin-bottom: 0.6rem;
}
.chart-card { padding: 0.75rem 0.9rem; }
.chart-title {
  font-size: 0.82rem;
  font-weight: 600;
  color: #444;
  margin-bottom: 0.5rem;
}
.threshold-section {
  margin: 0 0.9rem;
  border-radius: 16px;
  overflow: hidden;
  background:
    linear-gradient(rgba(255,255,255,0.55), rgba(255,255,255,0.55)),
    url('https://images.unsplash.com/photo-1625246333195-78d9c38ad449?w=800&auto=format&fit=crop')
    center/cover no-repeat;
  padding: 0.8rem 1rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
}
.t-card {
  background: rgba(255,255,255,0.7);
  border-radius: 10px;
  padding: 0.55rem 0.75rem;
}
.t-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.4rem;
}
.t-label { font-size: 0.8rem; color: #555; }
.t-val { font-size: 0.9rem; font-weight: 700; color: #1565c0; }
.slider {
  width: 100%;
  -webkit-appearance: none;
  appearance: none;
  height: 4px;
  border-radius: 2px;
  background: #d0d0d0;
  outline: none;
  cursor: pointer;
}
.slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 18px; height: 18px;
  border-radius: 50%;
  background: #1565c0;
  cursor: pointer;
  box-shadow: 0 1px 4px rgba(0,0,0,0.2);
}
</style>