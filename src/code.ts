import { bytesToBase64, clamp01 } from "./shared/utils";
import type {
  AIAnnotation,
  ApplyAnnotationsRequestMessage,
  ClearAnnotationsMessage,
  ExportImageRequestMessage,
  ExportImageResponseMessage,
  SelectionResponseMessage,
  SelectableNodeInfo,
  UIToPluginMessage
} from "./shared/types";
import { uiHtml } from "./ui-inline";

const UI_WIDTH = 420;
const UI_HEIGHT = 640;
const PIN_SIZE = 8;
const TEXT_PADDING = 8;

figma.showUI(uiHtml, { width: UI_WIDTH, height: UI_HEIGHT, title: "PRD Annotation Generator" });

const isExportable = (node: SceneNode): node is SceneNode & ExportMixin => {
  return typeof (node as ExportMixin).exportAsync === "function";
};

const getSelectionInfo = (): SelectionResponseMessage => {
  const selection = figma.currentPage.selection;
  const exportable = selection.filter(isExportable);

  if (selection.length === 0 || exportable.length === 0) {
    return {
      type: "SELECTION_RESPONSE",
      nodes: [],
      error: "当前选择为空或无法导出图片，请选择可导出的节点。"
    };
  }

  const nodes: SelectableNodeInfo[] = exportable.map((node) => ({
    id: node.id,
    name: node.name,
    type: node.type,
    width: node.width,
    height: node.height
  }));

  return { type: "SELECTION_RESPONSE", nodes };
};

const sendToUI = (message: SelectionResponseMessage | ExportImageResponseMessage) => {
  figma.ui.postMessage(message);
};

const sendError = (message: string, nodeId?: string) => {
  figma.ui.postMessage({ type: "ERROR", nodeId, message });
};

const getBoundingBox = (node: SceneNode): { x: number; y: number; width: number; height: number } => {
  if (node.absoluteBoundingBox) {
    const { x, y, width, height } = node.absoluteBoundingBox;
    return { x, y, width, height };
  }

  const transform = node.absoluteTransform;
  return {
    x: transform[0][2],
    y: transform[1][2],
    width: node.width,
    height: node.height
  };
};

const ensureFont = async () => {
  await figma.loadFontAsync({ family: "Inter", style: "Regular" });
};

const findAnnotationLayer = (node: SceneNode) => {
  const parent = node.parent;
  if (!parent) return null;
  const targetName = `PRD Annotations - ${node.name}`;
  return parent.findChild((child) => child.name === targetName) ?? null;
};

const clearAnnotationsForSelection = () => {
  const selection = figma.currentPage.selection;
  selection.forEach((node) => {
    const layer = findAnnotationLayer(node);
    if (layer) {
      layer.remove();
    }
  });
};

const applyAnnotations = async (
  node: SceneNode,
  annotations: AIAnnotation[]
): Promise<number> => {
  const parent = node.parent;
  if (!parent) {
    throw new Error("无法在根节点添加标注层");
  }

  const bbox = getBoundingBox(node);
  const existing = findAnnotationLayer(node);
  if (existing) existing.remove();

  const annotationFrame = figma.createFrame();
  annotationFrame.name = `PRD Annotations - ${node.name}`;
  annotationFrame.x = bbox.x;
  annotationFrame.y = bbox.y;
  annotationFrame.resizeWithoutConstraints(bbox.width, bbox.height);
  annotationFrame.fills = [];
  annotationFrame.strokes = [];
  annotationFrame.clipsContent = false;

  const nodeIndex = parent.children.indexOf(node);
  parent.insertChild(Math.min(nodeIndex + 1, parent.children.length), annotationFrame);

  await ensureFont();

  annotations.forEach((annotation, index) => {
    const relX = bbox.width * clamp01(annotation.x);
    const relY = bbox.height * clamp01(annotation.y);

    const pin = figma.createEllipse();
    pin.resize(PIN_SIZE, PIN_SIZE);
    pin.fills = [{ type: "SOLID", color: { r: 1, g: 0.35, b: 0.25 } }];
    pin.strokeWeight = 1;
    pin.strokes = [{ type: "SOLID", color: { r: 1, g: 0.2, b: 0.1 } }];

    const text = figma.createText();
    text.fontName = { family: "Inter", style: "Regular" };
    text.fontSize = 12;
    text.fills = [{ type: "SOLID", color: { r: 0.15, g: 0.15, b: 0.15 } }];
    text.textAutoResize = "WIDTH_AND_HEIGHT";
    const label = `${index + 1}. ${annotation.title}`;
    text.characters = `${label}\n${annotation.description}`;

    const pinRadius = PIN_SIZE / 2;
    const defaultTextX = relX + pinRadius + TEXT_PADDING;
    const defaultTextY = relY - text.height / 2;

    let textX = defaultTextX;
    let textY = defaultTextY;

    if (textX + text.width > bbox.width) {
      textX = relX - pinRadius - TEXT_PADDING - text.width;
    }

    if (textY + text.height > bbox.height) {
      textY = relY - text.height - TEXT_PADDING;
    }

    if (textY < 0) {
      textY = relY + pinRadius + TEXT_PADDING;
    }

    pin.x = relX - pinRadius;
    pin.y = relY - pinRadius;
    text.x = textX;
    text.y = textY;

    annotationFrame.appendChild(pin);
    annotationFrame.appendChild(text);
    figma.group([pin, text], annotationFrame);
  });

  return annotations.length;
};

figma.ui.onmessage = async (message: UIToPluginMessage) => {
  if (!message) return;

  switch (message.type) {
    case "UI_READY":
    case "SELECTION_REQUEST": {
      sendToUI(getSelectionInfo());
      return;
    }
    case "EXPORT_IMAGE_REQUEST": {
      const { nodeId } = message as ExportImageRequestMessage;
      const node = figma.getNodeById(nodeId);
      if (!node || node.type === "DOCUMENT" || node.type === "PAGE") {
        sendToUI({
          type: "EXPORT_IMAGE_RESPONSE",
          nodeId,
          width: 0,
          height: 0,
          bytesBase64: "",
          error: "节点不存在或不可导出"
        });
        return;
      }

      try {
        const exportable = node as SceneNode & ExportMixin;
        const bytes = await exportable.exportAsync({ format: "PNG" });
        const base64 = bytesToBase64(new Uint8Array(bytes));
        const width = (node as SceneNode).width;
        const height = (node as SceneNode).height;
        sendToUI({
          type: "EXPORT_IMAGE_RESPONSE",
          nodeId,
          width,
          height,
          bytesBase64: base64
        });
      } catch (error) {
        sendToUI({
          type: "EXPORT_IMAGE_RESPONSE",
          nodeId,
          width: 0,
          height: 0,
          bytesBase64: "",
          error: (error as Error).message
        });
      }
      return;
    }
    case "APPLY_ANNOTATIONS_REQUEST": {
      const { nodeId, annotations } = message as ApplyAnnotationsRequestMessage;
      const node = figma.getNodeById(nodeId);
      if (!node || node.type === "DOCUMENT" || node.type === "PAGE") {
        sendError("节点不存在，无法应用标注", nodeId);
        return;
      }

      try {
        const count = await applyAnnotations(node as SceneNode, annotations);
        figma.ui.postMessage({ type: "APPLY_ANNOTATIONS_DONE", nodeId, count });
      } catch (error) {
        sendError((error as Error).message, nodeId);
      }
      return;
    }
    case "CLEAR_ANNOTATIONS_REQUEST": {
      clearAnnotationsForSelection();
      return;
    }
    case "PROGRESS_UPDATE": {
      return;
    }
    default:
      return;
  }
};
