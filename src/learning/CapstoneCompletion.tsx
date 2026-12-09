import { useState } from 'react';
import { ArrowRight, CheckCircle, Copy, DownloadSimple } from '@phosphor-icons/react';
import { downloadSourceFile } from '../download';
import type { ProjectStep } from './types';

export function CapstoneCompletion({ step, source, xp, nextLabel, onNext, onReview }: {
  step: ProjectStep;
  source: string;
  xp: number;
  nextLabel: string;
  onNext: () => void;
  onReview: () => void;
}) {
  const [copyStatus, setCopyStatus] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const summary = step.description.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? step.description;

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(step.artifactShareCaption);
      setCopyStatus('Share caption copied.');
    } catch {
      setCopyStatus('Could not copy. Select the caption below and copy it manually.');
    }
  }

  function download() {
    try {
      downloadSourceFile(source, `${step.artifactTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')}.ino`);
      setDownloadError('');
    } catch {
      setDownloadError('Could not download. Review your project and use the editor download button to try again.');
    }
  }

  return <>
    <CheckCircle size={52} weight="duotone" />
    <p>Capstone complete</p>
    <h1>{step.artifactTitle}</h1>
    <p>+{xp} XP earned</p>
    <div className="academy-completion-summary"><strong>What you built</strong><span>{summary}</span></div>
    <div className="academy-capstone-actions">
      <button className="secondary-button" onClick={download}><DownloadSimple size={17} />Download sketch</button>
      <button className="secondary-button" onClick={copyCaption}><Copy size={17} />Copy share caption</button>
    </div>
    <p className="academy-share-caption">{step.artifactShareCaption}</p>
    <p role="status">{copyStatus}</p>
    {downloadError && <p role="alert">{downloadError}</p>}
    <button className="primary-button" onClick={onNext}>{nextLabel}<ArrowRight size={17} /></button>
    <button className="text-button" onClick={onReview}>Review this project</button>
  </>;
}
