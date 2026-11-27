// ═══ src/api/sheetEditApi.js ═══
import api from '../api';

const enc = encodeURIComponent;

export const sheetEditApi = {
    // Лёгкий контекст редактирования (без температурных рядов)
    getContext: (params, config) =>
        api.get('/sheet-edit/context', { params, ...config }),

    updateHeating: (payload) =>
        api.put('/sheet-edit/heating', payload),

    updateQuenching: (payload) =>
        api.put('/sheet-edit/quenching', payload),

    // Отпуск — существующие эндпоинты CassetteNEWController
    updateTempering: (id, payload) =>
        api.put(`/cassettenew/completed/${id}`, payload),

    editMeasurement: (businessKey, matId, reheatNum, payload) =>
        api.put(`/cassettenew/${enc(businessKey)}/edit-measurement/${enc(matId)}?reheatNum=${reheatNum}`, payload),

    addSheet: (sessionId, matId, reheatNum) =>
        api.post(`/cassettenew/completed/${sessionId}/add-sheet`, { matId, reheatNum }),

    removeSheet: (sessionId, matId, reheatNum, reason) =>
        api.delete(`/cassettenew/completed/${sessionId}/remove-sheet/${enc(matId)}/${reheatNum}`, { data: { reason } }),

    searchSheets: (params) =>
        api.get('/cassettenew/search-sheets', { params }),

    getAudit: (businessKey) =>
        api.get(`/cassettenew/${enc(businessKey)}/audit`),
};