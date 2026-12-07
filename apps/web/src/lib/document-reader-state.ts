import type { DocumentKind, ProjectDocumentResponse } from '@pm-doc-hub/shared';

export interface DocumentRequestTarget {
  projectId: string;
  kind: DocumentKind;
  revisionId: string;
}

export interface DocumentReaderState {
  requestId: number;
  requestKey: string;
  loading: boolean;
  doc: ProjectDocumentResponse | null;
  error: string | null;
}

export function buildDocumentRequestKey(target: DocumentRequestTarget): string {
  return `${target.projectId}::${target.kind}::${target.revisionId}`;
}

export function matchesDocumentTarget(
  target: DocumentRequestTarget,
  response: Pick<ProjectDocumentResponse, 'projectId' | 'kind' | 'revisionId'>,
): boolean {
  if (response.projectId !== target.projectId) return false;
  if (response.kind !== target.kind) return false;
  if (target.revisionId && response.revisionId !== target.revisionId) return false;
  return true;
}

export function createInitialDocumentReaderState(): DocumentReaderState {
  return {
    requestId: 0,
    requestKey: '',
    loading: true,
    doc: null,
    error: null,
  };
}

export function beginDocumentRequest(
  prev: DocumentReaderState,
  target: DocumentRequestTarget,
): DocumentReaderState {
  return {
    requestId: prev.requestId + 1,
    requestKey: buildDocumentRequestKey(target),
    loading: true,
    doc: null,
    error: null,
  };
}

export function resolveDocumentRequest(
  prev: DocumentReaderState,
  requestId: number,
  target: DocumentRequestTarget,
  response: ProjectDocumentResponse,
): DocumentReaderState {
  const expectedKey = buildDocumentRequestKey(target);
  if (prev.requestId !== requestId || prev.requestKey !== expectedKey) {
    return prev;
  }
  if (!matchesDocumentTarget(target, response)) {
    return {
      ...prev,
      loading: false,
      doc: null,
      error: '返回的文档内容与当前请求不匹配',
    };
  }
  return {
    ...prev,
    loading: false,
    doc: response,
    error: null,
  };
}

export function rejectDocumentRequest(
  prev: DocumentReaderState,
  requestId: number,
  target: DocumentRequestTarget,
  errorMessage: string,
): DocumentReaderState {
  const expectedKey = buildDocumentRequestKey(target);
  if (prev.requestId !== requestId || prev.requestKey !== expectedKey) {
    return prev;
  }
  return {
    ...prev,
    loading: false,
    doc: null,
    error: errorMessage,
  };
}

export function selectActiveDocument(
  state: DocumentReaderState,
  target: DocumentRequestTarget,
): ProjectDocumentResponse | null {
  if (state.loading || state.error) return null;
  if (state.requestKey !== buildDocumentRequestKey(target)) return null;
  if (!state.doc || !matchesDocumentTarget(target, state.doc)) return null;
  return state.doc;
}
