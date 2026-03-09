import express from 'express';
import bodyParser from 'body-parser';
import cors from 'cors';
import { handleRPC } from './rpc.js';
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';

const app = express();
const httpServer = createServer(app);
const wss = new WebSocketServer({ port: 8900 });
const port = 3000;

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

app.use(cors());
app.use(bodyParser.json({ limit: '1mb' }));

app.post('/', async (req, res) => {
    try {
        if (Array.isArray(req.body)) {
            const responses = await Promise.all(req.body.map(item => handleRPC(item)));
            res.json(responses);
        } else {
            const response = await handleRPC(req.body);
            res.json(response);
        }
    } catch (e) {
        console.error('RPC Error:', e);
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: e.message }, id: null });
    }
});

wss.on('connection', (ws) => {
    ws.on('message', (message) => {
        try {
            const request = JSON.parse(message);
            if (request.method && request.method.includes('Subscribe')) {
                ws.send(JSON.stringify({
                    jsonrpc: '2.0',
                    result: Math.floor(Math.random() * 1000000),
                    id: request.id
                }));
            }
        } catch (e) {
            // Ignore malformed WS messages
        }
    });
});

httpServer.listen(port, () => {
    console.log(`Mini Solana Validator listening on port ${port}`);
});