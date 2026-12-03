import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// GitHub Pages 주소가 https://woochoi.github.io/my-rag-chatbot/ 라서 빌드할 때만 base를 저장소 이름으로 둔다.
// 개발 서버(npm run dev)는 그대로 http://localhost:5173/ 에서 열린다.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/my-rag-chatbot/' : '/',
  plugins: [react()],
}))
