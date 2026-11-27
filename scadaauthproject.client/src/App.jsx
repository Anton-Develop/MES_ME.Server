// src/App.jsx
import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { CssBaseline, ThemeProvider, CircularProgress, Box } from '@mui/material';

// ─── Ядро (статично, грузится сразу) ─────────────────────────────
import { AuthProvider } from './context/AuthContext';
import { RoutePermissionsProvider } from './components/RoutePermissionsContext';
import theme from './theme';
import MainLayout from './components/MainLayout';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './components/Login';
import Register from './components/Register';

// ─── Ленивые страницы ────────────────────────────────────────────
const RolesManager           = lazy(() => import('./components/RolesManager'));
const RolePermissionsManager = lazy(() => import('./components/RolePermissionsManager'));
const RoutePermissionsManager = lazy(() => import('./components/RoutePermissionsManager'));
const UsersList              = lazy(() => import('./components/UsersList'));

const AnnealingSchedulePage  = lazy(() => import('./pages/AnnealingSchedulePage'));
const CassetteManagementPage = lazy(() => import('./pages/CassetteManagementPage'));
const ImportPage             = lazy(() => import('./pages/ImportPage'));
const InputDataView          = lazy(() => import('./pages/InputDataView'));
const AnnealingBatchPlanPage = lazy(() => import('./pages/AnnealingBatchPlanPage'));
const SheetStatusUpdater     = lazy(() => import('./pages/SheetStatusUpdater'));
const AnnealingReportPage    = lazy(() => import('./pages/AnnealingReportPage'));
const AnnealingPlanPage      = lazy(() => import('./pages/AnnealingPlanPage'));
const HMI                    = lazy(() => import('./pages/QuenchingHMI'));
const MeasurementHMI         = lazy(() => import('./pages/MeasurementHMI'));
const TemperingHMI           = lazy(() => import('./pages/TemperingHMI'));
const TemperingHeatReport    = lazy(() => import('./pages/TemperingHeatReport'));
const TemperingReport        = lazy(() => import('./components/Furnace/TemperingReport'));
const Defect                 = lazy(() => import('./pages/DefectsPage'));
const CassetteBuilder        = lazy(() => import('./pages/CassetteBuilder'));
const OperatorWorkplace      = lazy(() => import('./pages/OperatorWorkplace'));
const CassetteHistoryPage    = lazy(() => import('./pages/CassetteHistoryPage'));
const LineMonitoringHMI      = lazy(() => import('./pages/LineMonitoringHMI'));
const CassetteEditPage       = lazy(() => import('./pages/CassetteEditPage'));
const BatchPassportPage      = lazy(() => import('./pages/BatchPassportPage'));
const FurnaceSessionsList    = lazy(() => import('./components/Furnace/FurnaceSessionsList'));
const FurnaceReport          = lazy(() => import('./components/Furnace/FurnaceReport'));
const QuenchingReport        = lazy(() => import('./components/Furnace/QuenchingReport'));
const SheetCustomerReport    = lazy(() => import('./components/Furnace/SheetCustomerReport'));
const SheetEditPage          = lazy(() => import('./pages/SheetEditPage')); // ✅ ДОБАВЛЕНО: страница редактирования листа

// Единый fallback
const LazyFallback = () => (
  <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', bgcolor: '#0d1117' }}>
    <CircularProgress />
  </Box>
);

const Unauthorized = () => (
  <div style={{ padding: 32, textAlign: 'center' }}>
    <h2>Доступ запрещён</h2>
    <p>У вас нет прав для просмотра этой страницы.</p>
  </div>
);

const App = () => (
  <BrowserRouter>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider>
        <RoutePermissionsProvider>
          <Routes>
            {/* Публичные */}
            <Route path="/login" element={<Login />} />
            <Route path="/unauthorized" element={<Unauthorized />} />
            <Route path="/tempering/report" element={
              <Suspense fallback={<LazyFallback />}><TemperingReport /></Suspense>
            } />

            {/* Защищённые, вложены в MainLayout */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <MainLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={null} />

              <Route path="register" element={
                <ProtectedRoute allowedRoles={['superadmin', 'developer']} requireRouteAccess={false}>
                  <Suspense fallback={<LazyFallback />}>
                    <Register />
                  </Suspense>
                </ProtectedRoute>
              } />

              <Route path="users" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><UsersList /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="roles" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><RolesManager /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="permissions" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><RolePermissionsManager /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="route-permissions" element={
                <ProtectedRoute allowedRoles={['superadmin', 'developer']} requireRouteAccess={false}>
                  <Suspense fallback={<LazyFallback />}><RoutePermissionsManager /></Suspense>
                </ProtectedRoute>
              } />

              <Route path="input-data" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><InputDataView /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="import" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><ImportPage /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="annealing-batch-plan" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><AnnealingBatchPlanPage /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="annealing-schedule" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><AnnealingSchedulePage /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="annealing-report" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><AnnealingReportPage /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="AnnealingPlan-cassete" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><AnnealingPlanPage /></Suspense>
                </ProtectedRoute>
              } />

              <Route path="HMI" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><HMI /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="LineMonitoringHMI" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><LineMonitoringHMI /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="measurement-hmi" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><MeasurementHMI /></Suspense>
                </ProtectedRoute>
              } />

              <Route path="cassette-management" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><CassetteManagementPage /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="CassetteEditPage" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><CassetteEditPage /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="BatchPassportPage" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><BatchPassportPage /></Suspense>
                </ProtectedRoute>
              } />

              <Route path="sheet-status-updater" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><SheetStatusUpdater /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="furnace/sessions" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><FurnaceSessionsList /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="furnace/report" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><FurnaceReport /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="quenching/report" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><QuenchingReport /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="sheet-report" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><SheetCustomerReport /></Suspense>
                </ProtectedRoute>
              } />

              {/* ✅ ДОБАВЛЕНО: редактирование листа — только master/superadmin/developer,
                  requireRouteAccess={false}, чтобы не зависеть от настройки прав маршрутов */}
              <Route path="sheet-edit" element={
                <ProtectedRoute allowedRoles={['master', 'superadmin', 'developer']} requireRouteAccess={false}>
                  <Suspense fallback={<LazyFallback />}><SheetEditPage /></Suspense>
                </ProtectedRoute>
              } />

              <Route path="tempering-hmi" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><TemperingHMI /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="TemperingHeatReport" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><TemperingHeatReport /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="Defect" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><Defect /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="CassetteBuilder" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><CassetteBuilder /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="OperatorWorkplace" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><OperatorWorkplace /></Suspense>
                </ProtectedRoute>
              } />
              <Route path="CassetteHistoryPage" element={
                <ProtectedRoute>
                  <Suspense fallback={<LazyFallback />}><CassetteHistoryPage /></Suspense>
                </ProtectedRoute>
              } />

              <Route path="*" element={<Navigate to="/unauthorized" replace />} />
            </Route>
          </Routes>
        </RoutePermissionsProvider>
      </AuthProvider>
    </ThemeProvider>
  </BrowserRouter>
);

export default App;