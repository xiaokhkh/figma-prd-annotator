export type Granularity = "coarse" | "normal" | "detailed";
export type Severity = "P0" | "P1" | "P2";
export type AnnotationType = "feature" | "issue" | "copy" | "interaction" | "layout";

export type AIAnnotation = {
  id: string;
  x: number;
  y: number;
  title: string;
  description: string;
  section?: string;
  severity?: Severity;
  type?: AnnotationType;
};

export type PRDData = {
  overview?: string;
  goals?: string[];
  nonGoals?: string[];
  userStories?: string[];
  acceptanceCriteria?: string[];
  edgeCases?: string[];
  analytics?: string[];
};

export type AIResponse = {
  version: "1";
  annotations: AIAnnotation[];
  prd?: PRDData;
};

export type SelectableNodeInfo = {
  id: string;
  name: string;
  type: string;
  width: number;
  height: number;
};

export type UIReadyMessage = { type: "UI_READY" };
export type SelectionRequestMessage = { type: "SELECTION_REQUEST" };
export type SelectionResponseMessage = {
  type: "SELECTION_RESPONSE";
  nodes: SelectableNodeInfo[];
  error?: string;
};

export type ExportImageRequestMessage = {
  type: "EXPORT_IMAGE_REQUEST";
  nodeId: string;
};

export type ExportImageResponseMessage = {
  type: "EXPORT_IMAGE_RESPONSE";
  nodeId: string;
  width: number;
  height: number;
  bytesBase64: string;
  error?: string;
};

export type ApplyAnnotationsRequestMessage = {
  type: "APPLY_ANNOTATIONS_REQUEST";
  nodeId: string;
  annotations: AIAnnotation[];
  prd?: PRDData;
};

export type ApplyAnnotationsDoneMessage = {
  type: "APPLY_ANNOTATIONS_DONE";
  nodeId: string;
  count: number;
};

export type ErrorMessage = {
  type: "ERROR";
  nodeId?: string;
  message: string;
};

export type ProgressUpdateMessage = {
  type: "PROGRESS_UPDATE";
  current: number;
  total: number;
  nodeName: string;
};

export type ClearAnnotationsMessage = {
  type: "CLEAR_ANNOTATIONS_REQUEST";
};

export type PluginToUIMessage =
  | SelectionResponseMessage
  | ExportImageResponseMessage
  | ApplyAnnotationsDoneMessage
  | ErrorMessage
  | ProgressUpdateMessage;

export type UIToPluginMessage =
  | UIReadyMessage
  | SelectionRequestMessage
  | ExportImageRequestMessage
  | ApplyAnnotationsRequestMessage
  | ProgressUpdateMessage
  | ClearAnnotationsMessage;

const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export const parseAIResponse = (value: unknown): AIResponse => {
  if (!value || typeof value !== "object") {
    throw new Error("AI response is not an object");
  }

  const response = value as AIResponse;

  if (response.version !== "1") {
    throw new Error("AI response version mismatch");
  }

  if (!Array.isArray(response.annotations)) {
    throw new Error("AI response annotations missing");
  }

  response.annotations.forEach((annotation, index) => {
    if (!annotation || typeof annotation !== "object") {
      throw new Error(`Annotation at index ${index} is invalid`);
    }
    if (!isString(annotation.id)) {
      throw new Error(`Annotation ${index} id missing`);
    }
    if (!isNumber(annotation.x) || !isNumber(annotation.y)) {
      throw new Error(`Annotation ${index} coordinates invalid`);
    }
    if (!isString(annotation.title) || !isString(annotation.description)) {
      throw new Error(`Annotation ${index} text missing`);
    }
  });

  if (response.prd) {
    const prd = response.prd;
    if (prd.overview && !isString(prd.overview)) {
      throw new Error("PRD overview invalid");
    }
    if (prd.goals && !isStringArray(prd.goals)) {
      throw new Error("PRD goals invalid");
    }
    if (prd.nonGoals && !isStringArray(prd.nonGoals)) {
      throw new Error("PRD nonGoals invalid");
    }
    if (prd.userStories && !isStringArray(prd.userStories)) {
      throw new Error("PRD userStories invalid");
    }
    if (prd.acceptanceCriteria && !isStringArray(prd.acceptanceCriteria)) {
      throw new Error("PRD acceptanceCriteria invalid");
    }
    if (prd.edgeCases && !isStringArray(prd.edgeCases)) {
      throw new Error("PRD edgeCases invalid");
    }
    if (prd.analytics && !isStringArray(prd.analytics)) {
      throw new Error("PRD analytics invalid");
    }
  }

  return response;
};
