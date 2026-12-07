import { describe, expect, it } from 'vitest';
import type { ProjectDocumentResponse } from '@pm-doc-hub/shared';
import {
  beginDocumentRequest,
  createInitialDocumentReaderState,
  rejectDocumentRequest,
  resolveDocumentRequest,
  selectActiveDocument,
  type DocumentRequestTarget,
} from '../src/lib/document-reader-state';

function makeDoc(
  projectId: string,
  kind: 'prd' | 'changelog',
  revisionId: string,
  content: string,
): ProjectDocumentResponse {
  return {
    projectId,
    projectName: `Project ${projectId}`,
    entryFile: 'index.html',
    kind,
    revisionId,
    revisionNumber: 1,
    version: 'v1.0',
    content,
    updatedAt: '2026-12-07T00:00:00.000Z',
    hasPrd: true,
    hasChangelog: true,
    revisions: [],
  };
}

describe('document-reader-state', () => {
  it('clears previous document immediately on switch and discards out-of-order stale responses', () => {
    const targetA: DocumentRequestTarget = { projectId: 'p1', kind: 'prd', revisionId: 'r1' };
    const targetB: DocumentRequestTarget = { projectId: 'p1', kind: 'changelog', revisionId: 'r2' };

    let state = createInitialDocumentReaderState();
    state = beginDocumentRequest(state, targetA);
    const reqA = state.requestId;

    // Switch to target B before target A resolves
    state = beginDocumentRequest(state, targetB);
    const reqB = state.requestId;
    expect(selectActiveDocument(state, targetB)).toBeNull();

    // Late response for target A must be discarded
    state = resolveDocumentRequest(state, reqA, targetA, makeDoc('p1', 'prd', 'r1', '# Old PRD'));
    expect(selectActiveDocument(state, targetB)).toBeNull();
    expect(state.loading).toBe(true);

    // Response for target B binds cleanly
    state = resolveDocumentRequest(
      state,
      reqB,
      targetB,
      makeDoc('p1', 'changelog', 'r2', '# New Changelog'),
    );
    expect(selectActiveDocument(state, targetB)?.content).toBe('# New Changelog');
  });

  it('clears content and disables active document when switched document fails to load', () => {
    const targetA: DocumentRequestTarget = { projectId: 'p1', kind: 'prd', revisionId: 'r1' };
    const targetB: DocumentRequestTarget = { projectId: 'p2', kind: 'prd', revisionId: 'r9' };

    let state = beginDocumentRequest(createInitialDocumentReaderState(), targetA);
    state = resolveDocumentRequest(
      state,
      state.requestId,
      targetA,
      makeDoc('p1', 'prd', 'r1', '# Project 1 PRD'),
    );
    expect(selectActiveDocument(state, targetA)?.content).toBe('# Project 1 PRD');

    // Switch to target B and fail
    state = beginDocumentRequest(state, targetB);
    expect(selectActiveDocument(state, targetB)).toBeNull();

    state = rejectDocumentRequest(state, state.requestId, targetB, '文档不存在');
    expect(state.error).toBe('文档不存在');
    expect(state.doc).toBeNull();
    expect(selectActiveDocument(state, targetB)).toBeNull();
    expect(selectActiveDocument(state, targetA)).toBeNull();
  });

  it('rejects response whose payload does not match requested project/kind/revisionId', () => {
    const target: DocumentRequestTarget = { projectId: 'p1', kind: 'prd', revisionId: 'r2' };
    let state = beginDocumentRequest(createInitialDocumentReaderState(), target);
    state = resolveDocumentRequest(
      state,
      state.requestId,
      target,
      makeDoc('p1', 'prd', 'r1', '# Wrong Revision'),
    );
    expect(state.doc).toBeNull();
    expect(state.error).toBeTruthy();
    expect(selectActiveDocument(state, target)).toBeNull();
  });
});
