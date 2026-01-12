import http from "node:http";

const PORT = process.env.PORT || 8787;

const hashString = (value) => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
};

const seededRandom = (seed) => {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
};

const server = http.createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/annotate") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });

  req.on("end", () => {
    try {
      const payload = JSON.parse(body || "{}");
      const nodeName = payload?.meta?.nodeName || "Untitled";
      const maxAnnotations = payload?.maxAnnotations || 5;
      const random = seededRandom(hashString(nodeName));
      const count = Math.max(3, Math.min(5, maxAnnotations));

      const annotations = Array.from({ length: count }, (_, index) => ({
        id: `A${index + 1}`,
        x: Number(random().toFixed(4)),
        y: Number(random().toFixed(4)),
        title: "Mock 标注点",
        description: "这里是来自 mock server 的说明文本。\n补充需求或边界情况。",
        section: "User Flow",
        severity: index % 2 === 0 ? "P1" : "P2",
        type: "feature"
      }));

      const response = {
        version: "1",
        annotations,
        prd: {
          overview: "Mock 服务返回的 PRD 总览。",
          goals: ["演示插件流程", "验证标注落位"],
          edgeCases: ["空状态", "网络失败"]
        }
      };

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(response));
    } catch (error) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: error.message }));
    }
  });
});

server.listen(PORT, () => {
  console.log(`Mock AI server running on http://localhost:${PORT}/annotate`);
});
