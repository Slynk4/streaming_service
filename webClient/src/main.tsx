
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './pages/index.css'
import Login from './pages/Form.tsx'


createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Login />
  </StrictMode>,
)
