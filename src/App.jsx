import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { NotificationProvider } from './contexts/NotificationContext';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import DashboardPage from './pages/DashboardPage';
import StatsPage from './pages/StatsPage';
import Workspace from './Workspace';
import { Box, CircularProgress } from '@mui/material';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'background.default'
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children;
}

ProtectedRoute.propTypes = {
  children: PropTypes.node
};

const isLocalMode = import.meta.env.VITE_LOCAL_MODE === 'true';

function App() {
  // Record one privacy-preserving visit per browser session
  useEffect(() => {
    if (isLocalMode) return;
    try {
      if (sessionStorage.getItem('cgra_visit_recorded')) return;
      sessionStorage.setItem('cgra_visit_recorded', '1');
      fetch('/api/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: window.location.pathname || '/' })
      }).catch(() => {});
    } catch {
      // Ignore storage / network errors
    }
  }, []);

  return (
    <BrowserRouter>
      <AuthProvider>
        <NotificationProvider>
          <Routes>
            <Route
              path="/"
              element={isLocalMode ? <Navigate to="/workspace/local-default" replace /> : <LandingPage />}
            />
            <Route path="/stats" element={<StatsPage />} />
            <Route
              path="/login"
              element={isLocalMode ? <Navigate to="/workspace/local-default" replace /> : <LoginPage />}
            />
            <Route
              path="/signup"
              element={isLocalMode ? <Navigate to="/workspace/local-default" replace /> : <SignupPage />}
            />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/workspace/:projectId"
              element={
                <ProtectedRoute>
                  <Workspace />
                </ProtectedRoute>
              }
            />
          </Routes>
        </NotificationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
