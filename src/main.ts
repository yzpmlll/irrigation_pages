// 1. 从 Vue 里导入一个工具函数：createApp
import { createApp } from 'vue'

// 2. 导入我们自己写的根组件：App.vue
import App from './App.vue'

// 3. 创建 Vue 应用 → 挂载到页面上的 #app 元素
createApp(App).mount('#app')