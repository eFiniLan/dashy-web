# Dashy Development Learnings

## WebRTC vs WebSocket for Data Streaming (2026-02)

### Problem
aiortc (Python WebRTC library) has a bug with Firefox where data channels appear to work but `onmessage` never fires:
- ICE connects successfully
- SCTP connects (`state: connected`)
- Data channel opens on both sides (`state: open`)
- Server `channel.send()` succeeds (no errors)
- Firefox's `onmessage` handler never fires

### Failed Attempts
- Server-side data channel creation
- SDP normalization (max-message-size, SCTP format)
- mDNS candidate filtering
- Binary vs text message formats
- Early handler setup to avoid race conditions

### Solution
Use WebSocket for data streaming instead of WebRTC data channels:
- `serverd.py` hosts `/api/ws` endpoint that streams `dashyState`
- `webrtc.js` uses WebSocket for data-only connections (all browsers)
- WebRTC is only used when video is needed

### Architecture (initial pivot)
```
Data-only connections  →  WebSocket via serverd.py:5088/api/ws
Video connections      →  WebRTC via webrtcd.py:5001/stream
```

### Follow-up: video removed entirely (2026-05)
Once the Tesla theme moved to a fully synthetic, data-driven HUD, the
live camera feed was no longer needed. The whole WebRTC stack (server
proxy, peer-connection code, webrtcd dependency) was deleted. Dashy is
now WebSocket-only end to end.

### Key Takeaway
WebSocket is simpler and more reliable for data streaming. Don't over-engineer WebRTC data channels when a plain WebSocket works better.
