import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthProvider } from './context/AuthContext';
import './index.css'
import App from './App.tsx'
import { ConfirmProvider } from './context/ConfirmContext.tsx';
import { PwaProvider } from './context/PwaContext.tsx';


createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <PwaProvider>
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </PwaProvider>
    </AuthProvider>
  </StrictMode>,
)
