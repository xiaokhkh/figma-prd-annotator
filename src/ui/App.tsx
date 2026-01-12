import React, { useCallback, useEffect, useRef, useState } from "react";
import type {
  AIAnnotation,
  AIResponse,
  ApplyAnnotationsDoneMessage,
  ExportImageResponseMessage,
  Granularity,
  PluginToUIMessage,
  SelectableNodeInfo,
  SelectionResponseMessage
} from "../shared/types";
import { clamp01, hashString, seededRandom } from "../shared/utils";
import { parseAIResponse } from "../shared/types";

const DEFAULT_ENDPOINT = "http://localhost:8787/annotate";

type ResultSummary = {
  nodeId: string;
  name: string;
  count: number;
  error?: string;
};

type PendingExport = {
  resolve: (value: ExportImageResponseMessage) => void;
  reject: (message: string) => void;
};

type PendingApply = {
  resolve: (value: ApplyAnnotationsDoneMessage) => void;
  reject: (message: string) => void;
};

const postMessage = (message: unknown) => {
  parent.postMessage({ pluginMessage: message }, "*");
};

const generateMockResponse = (nodeName: string, maxAnnotations: number): AIResponse => {
  const seed = hashString(nodeName);
  const random = seededRandom(seed);
  const count = Math.max(3, Math.min(5, maxAnnotations));
  const annotations: AIAnnotation[] = Array.from({ length: count }, (_, index) => {
    const x = random();
    const y = random();
    const id = `A${index + 1}`;
    const feature = ["入口", "搜索", "转化", "视觉层次", "CTA", "反馈提示"][
      index % 6
    ];
    return {
      id,
      x,
      y,
      title: `${feature}关注点`,
      description: `说明 ${feature} 的目标用户、触发条件与展示逻辑。\n补充边界情况与异常处理。`,
      section: "User Flow",
      severity: index % 2 === 0 ? "P1" : "P2",
      type: "feature"
    };
  });

  return {
    version: "1",
    annotations,
    prd: {
      overview: "这是一个用于演示的 Mock PRD 总览。",
      goals: ["梳理关键流程", "标注风险点"],
      edgeCases: ["弱网加载", "空状态"]
    }
  };
};

const sanitizeAnnotations = (annotations: AIAnnotation[]): AIAnnotation[] =>
  annotations
    .map((annotation) => ({
      ...annotation,
      x: clamp01(annotation.x),
      y: clamp01(annotation.y)
    }))
    .filter((annotation) =>
      annotation.title.trim() && annotation.description.trim()
    );

const App: React.FC = () => {
  const [selection, setSelection] = useState<SelectableNodeInfo[]>([]);
  const [selectionError, setSelectionError] = useState<string | undefined>(undefined);
  const [prompt, setPrompt] = useState("");
  const [maxAnnotations, setMaxAnnotations] = useState(8);
  const [granularity, setGranularity] = useState<Granularity>("normal");
  const [endpoint, setEndpoint] = useState(DEFAULT_ENDPOINT);
  const [progress, setProgress] = useState<{ current: number; total: number; nodeName: string } | null>(
    null
  );
  const [results, setResults] = useState<ResultSummary[]>([]);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCancelled, setIsCancelled] = useState(false);

  const pendingExports = useRef<Map<string, PendingExport>>(new Map());
  const pendingApplies = useRef<Map<string, PendingApply>>(new Map());
  const cancelRef = useRef(false);

  const requestSelection = useCallback(() => {
    postMessage({ type: "SELECTION_REQUEST" });
  }, []);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const message = event.data.pluginMessage as PluginToUIMessage | undefined;
      if (!message) return;

      switch (message.type) {
        case "SELECTION_RESPONSE": {
          const payload = message as SelectionResponseMessage;
          setSelection(payload.nodes);
          setSelectionError(payload.error);
          return;
        }
        case "EXPORT_IMAGE_RESPONSE": {
          const payload = message as ExportImageResponseMessage;
          const pending = pendingExports.current.get(payload.nodeId);
          if (!pending) return;
          pendingExports.current.delete(payload.nodeId);
          if (payload.error) {
            pending.reject(payload.error);
          } else {
            pending.resolve(payload);
          }
          return;
        }
        case "APPLY_ANNOTATIONS_DONE": {
          const payload = message as ApplyAnnotationsDoneMessage;
          const pending = pendingApplies.current.get(payload.nodeId);
          if (!pending) return;
          pendingApplies.current.delete(payload.nodeId);
          pending.resolve(payload);
          return;
        }
        case "ERROR": {
          setGlobalError(message.message);
          return;
        }
        case "PROGRESS_UPDATE": {
          setProgress({
            current: message.current,
            total: message.total,
            nodeName: message.nodeName
          });
          return;
        }
        default:
          return;
      }
    };

    window.addEventListener("message", handleMessage);
    postMessage({ type: "UI_READY" });
    requestSelection();
    return () => window.removeEventListener("message", handleMessage);
  }, [requestSelection]);

  const waitForExport = (nodeId: string) =>
    new Promise<ExportImageResponseMessage>((resolve, reject) => {
      pendingExports.current.set(nodeId, { resolve, reject });
      postMessage({ type: "EXPORT_IMAGE_REQUEST", nodeId });
    });

  const waitForApply = (nodeId: string, annotations: AIAnnotation[], prd?: AIResponse["prd"]) =>
    new Promise<ApplyAnnotationsDoneMessage>((resolve, reject) => {
      pendingApplies.current.set(nodeId, { resolve, reject });
      postMessage({ type: "APPLY_ANNOTATIONS_REQUEST", nodeId, annotations, prd });
    });

  const callAI = async (payload: {
    imageBase64: string;
    nodeName: string;
    width: number;
    height: number;
  }): Promise<AIResponse> => {
    if (!endpoint.trim()) {
      return generateMockResponse(payload.nodeName, maxAnnotations);
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64: payload.imageBase64,
        prompt,
        maxAnnotations,
        granularity,
        meta: {
          nodeName: payload.nodeName,
          width: payload.width,
          height: payload.height
        }
      })
    });

    if (!response.ok) {
      throw new Error(`AI request failed (${response.status})`);
    }

    const json = await response.json();
    return parseAIResponse(json);
  };

  const handleGenerate = async () => {
    setGlobalError(null);
    setResults([]);
    setIsCancelled(false);
    cancelRef.current = false;

    if (!selection.length) {
      setGlobalError("请先在画布中选择可导出的节点。");
      return;
    }

    setIsProcessing(true);
    const summaries: ResultSummary[] = [];

    for (let i = 0; i < selection.length; i += 1) {
      if (cancelRef.current) break;

      const node = selection[i];
      const current = i + 1;
      setProgress({ current, total: selection.length, nodeName: node.name });
      postMessage({ type: "PROGRESS_UPDATE", current, total: selection.length, nodeName: node.name });

      try {
        const exportResult = await waitForExport(node.id);
        const imageBase64 = exportResult.bytesBase64;
        let aiResponse: AIResponse;

        try {
          aiResponse = await callAI({
            imageBase64,
            nodeName: node.name,
            width: exportResult.width,
            height: exportResult.height
          });
        } catch (error) {
          aiResponse = generateMockResponse(node.name, maxAnnotations);
          setGlobalError(`节点 ${node.name} 使用 mock 数据：${(error as Error).message}`);
        }

        const annotations = sanitizeAnnotations(aiResponse.annotations);
        const applyResult = await waitForApply(node.id, annotations, aiResponse.prd);
        summaries.push({
          nodeId: node.id,
          name: node.name,
          count: applyResult.count
        });
      } catch (error) {
        summaries.push({
          nodeId: node.id,
          name: node.name,
          count: 0,
          error: (error as Error).message
        });
      }
    }

    if (cancelRef.current) {
      setIsCancelled(true);
    }

    setResults(summaries);
    setIsProcessing(false);
  };

  const handleCancel = () => {
    cancelRef.current = true;
  };

  const handleClear = () => {
    postMessage({ type: "CLEAR_ANNOTATIONS_REQUEST" });
  };

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>PRD Annotation Generator</h1>
          <p>为选中的设计稿生成结构化 PRD 标注层。</p>
        </div>
        <button className="ghost" onClick={requestSelection} disabled={isProcessing}>
          刷新选择
        </button>
      </header>

      {selectionError && <div className="alert error">{selectionError}</div>}
      {globalError && <div className="alert warn">{globalError}</div>}

      <section className="panel">
        <h2>选中节点</h2>
        {selection.length === 0 ? (
          <div className="empty">
            请选择包含图片的节点（Rectangle/Frame/Component/Instance/Group 等）。
          </div>
        ) : (
          <ul className="list">
            {selection.map((node) => (
              <li key={node.id}>
                <div className="list-title">{node.name}</div>
                <div className="list-meta">
                  {node.type} · {Math.round(node.width)} × {Math.round(node.height)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>标注设置</h2>
        <label className="field">
          <span>Prompt</span>
          <textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="例如：生成关键用户路径、交互提示、空状态说明"
            rows={4}
          />
        </label>
        <div className="grid">
          <label className="field">
            <span>最大标注数</span>
            <input
              type="number"
              min={1}
              max={20}
              value={maxAnnotations}
              onChange={(event) => setMaxAnnotations(Number(event.target.value))}
            />
          </label>
          <label className="field">
            <span>颗粒度</span>
            <select value={granularity} onChange={(event) => setGranularity(event.target.value as Granularity)}>
              <option value="coarse">粗略</option>
              <option value="normal">正常</option>
              <option value="detailed">详细</option>
            </select>
          </label>
        </div>
        <label className="field">
          <span>AI Endpoint</span>
          <input value={endpoint} onChange={(event) => setEndpoint(event.target.value)} />
          <small>留空将使用内置 Mock 数据。</small>
        </label>
      </section>

      <section className="panel">
        <h2>执行</h2>
        {progress && (
          <div className="progress">
            正在处理：{progress.nodeName} ({progress.current}/{progress.total})
          </div>
        )}
        {isCancelled && <div className="alert warn">已取消后续处理。</div>}
        <div className="actions">
          <button onClick={handleGenerate} disabled={isProcessing || selection.length === 0}>
            {isProcessing ? "处理中..." : "生成 PRD 标注"}
          </button>
          <button className="ghost" onClick={handleCancel} disabled={!isProcessing}>
            取消
          </button>
          <button className="ghost" onClick={handleClear} disabled={isProcessing}>
            清理标注
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>结果汇总</h2>
        {results.length === 0 ? (
          <div className="empty">尚无结果。</div>
        ) : (
          <ul className="list">
            {results.map((item) => (
              <li key={item.nodeId}>
                <div className="list-title">{item.name}</div>
                <div className="list-meta">
                  {item.error ? `失败：${item.error}` : `生成 ${item.count} 个标注`}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default App;
