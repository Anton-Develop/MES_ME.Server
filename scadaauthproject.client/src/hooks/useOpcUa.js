// src/hooks/useOpcUa.js
import { useEffect, useRef, useState, useCallback } from 'react';
import * as signalR from '@microsoft/signalr';

const HUB_URL = process.env.REACT_APP_API_URL
    ? process.env.REACT_APP_API_URL.replace('/api', '/hubs/opc')
    : 'http://localhost:5000/hubs/opc';

// Синглтон соединения
let _connection = null;
let _connectionPromise = null; // ← Фикс race condition
const _subscribers = new Set();

const _listeners = new Set();

function getConnection() {
    if (!_connection) {
        _connection = new signalR.HubConnectionBuilder()
            .withUrl(HUB_URL, {
                accessTokenFactory: () => localStorage.getItem('token') || '',
            })
            .withAutomaticReconnect({
                nextRetryDelayInMilliseconds: ctx =>
                    [1000, 2000, 5000, 10000][ctx.previousRetryCount] ?? 30000,
            })
            .configureLogging(signalR.LogLevel.Warning)
            .build();

        _connection.onreconnected(() => _listeners.forEach(fn => fn()));
        _connection.onreconnecting(() => _listeners.forEach(fn => fn()));
        _connection.onclose(() => _listeners.forEach(fn => fn()));

        // Глобальный диспетчер тегов
        _connection.on('TagUpdate', ({ alias, value }) => {
            _subscribers.forEach(fn => fn(alias, value));
        });
    }
    return _connection;
}

// Фикс: Promise-based ensureConnected — все ждут ОДНО подключение
async function ensureConnected() {
    const conn = getConnection();
    if (conn.state === signalR.HubConnectionState.Connected) return conn;
    
    // Если уже идёт подключение — ждём тот же Promise
    if (_connectionPromise) return _connectionPromise;

    _connectionPromise = (async () => {
        try {
            await conn.start();
            console.log('[OPC UA] SignalR connected');
            return conn;
        } catch (e) {
            console.error('[OPC UA] Connection failed:', e);
            throw e;
        } finally {
            _connectionPromise = null;
        }
    })();

    return _connectionPromise;
}

export function useOpcUa(aliases = []) {
    const [values, setValues] = useState({});
    const [connected, setConnected] = useState(false);
    const [connecting, setConnecting] = useState(false); // ← Новое состояние
    const [error, setError] = useState(null);              // ← Новое состояние
    const [snapshot, setSnapshot] = useState(false);

    const aliasSet = useRef(new Set(aliases));

    useEffect(() => {
        aliasSet.current = new Set(aliases);
    }, [aliases.join(',')]); // eslint-disable-line

    useEffect(() => {
        let mounted = true;
        const conn = getConnection();

        // ✅ ИМЕНОВАННАЯ функция для Snapshot — чтобы корректно отписаться
        const snapshotHandler = (all) => {
            if (!mounted) return;
            const filtered = {};
            for (const [alias, val] of Object.entries(all)) {
                if (aliasSet.current.size === 0 || aliasSet.current.has(alias))
                    filtered[alias] = val;
            }
            setValues(filtered);
            setSnapshot(true);
        };
        conn.on('Snapshot', snapshotHandler);

        const handler = (alias, val) => {
            if (!mounted) return;
            if (aliasSet.current.size > 0 && !aliasSet.current.has(alias)) return;
            setValues(prev => ({ ...prev, [alias]: val }));
        };
        _subscribers.add(handler);

        let generation = 0;
        let timer;
        const names = new Set(aliases.map(a => a.split('.')[0]));
        const refresh = async (subscribe = true) => {
            clearTimeout(timer);
            const id = ++generation;
            const active = () => mounted && id === generation;
            const state = signalR.HubConnectionState;
            if (subscribe) {
                setConnected(false);
                setConnecting(true);
                setSnapshot(false);
                setError(null);
            }
            if (conn.state === state.Reconnecting) return;

            const timeout = setTimeout(() => {
                if (active()) {
                    setConnected(false);
                    setConnecting(false);
                    setError('Нет ответа от сервера');
                }
            }, 6000);
            try {
                const c = await ensureConnected();
                if (!active()) return;
                if (subscribe) {
                    if (aliases.length) await c.invoke('Subscribe', aliases);
                    if (!active()) return;
                    await c.invoke('GetSnapshot');
                    if (!active()) return;
                }
                const states = await c.invoke('GetConnectionStates');
                if (!active()) return;
                const controllers = Object.keys(states);
                const relevant = controllers.filter(name => names.has(name));
                const targets = relevant.length ? relevant : controllers;
                const offline = targets.filter(name => !states[name]);
                const ok = targets.length > 0 && !offline.length;
                setConnected(ok);
                setConnecting(false);
                setError(ok ? null : 'Нет связи OPC UA: ' + offline.join(', '));
                timer = setTimeout(() => refresh(false), 3000);
            } catch (e) {
                if (!active()) return;
                setConnected(false);
                setConnecting(false);
                setError(e?.message || 'Ошибка соединения');
                timer = setTimeout(() => refresh(), 5000);
            } finally {
                clearTimeout(timeout);
            }
        };
        const restart = () => refresh();
        _listeners.add(restart);
        restart();

        return () => {
            mounted = false;
            clearTimeout(timer);
            _listeners.delete(restart);
            _subscribers.delete(handler);
            conn.off('Snapshot', snapshotHandler);
            if (aliases.length > 0 && conn.state === signalR.HubConnectionState.Connected) {
                conn.invoke('Unsubscribe', aliases).catch(() => { });
            }
        };
    }, [aliases.join(',')]); // eslint-disable-line

    const write = useCallback(async (alias, value) => {
        const conn = getConnection();
        if (conn.state !== signalR.HubConnectionState.Connected) {
            console.warn('[OPC UA] Write failed: not connected');
            return false;
        }
        try {
            return await conn.invoke('Write', alias, value);
        } catch (e) {
            console.error('[OPC UA] Write error', e);
            return false;
        }
    }, []);

    return { values, connected, connecting, error, snapshot, write };
}

export function useOpcTag(alias) {
    const { values, connected, connecting, error, write } = useOpcUa([alias]);
    return {
        value: values[alias]?.value ?? null,
        timestamp: values[alias]?.timestamp,
        isGood: connected && (values[alias]?.isGood ?? false),
        connected,
        connecting,
        error,
        write: (val) => write(alias, val),
    };
}