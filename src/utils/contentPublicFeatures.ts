type Publication = { type?: string; publishStatus?: string; repositoryStatus?: string; sourceVisibility?: string };

export function isPrivatePublication(content: Publication | null | undefined) {
  // A published manifest can still be visible only to the author.
  const status = content?.publishStatus || content?.repositoryStatus;
  return status === 'private' || status === 'draft';
}

export function canLoadPublicBookFeatures(content: Publication | null | undefined) {
  return content?.type === 'book' && !isPrivatePublication(content);
}
