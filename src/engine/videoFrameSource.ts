export function attachVideoFrameSource(video: HTMLVideoElement): void {
  // WebKitGTK не отдаёт кадры на паузе от видео вне DOM или с display: none.
  video.style.cssText = 'position:fixed;left:-2px;top:0;width:1px;height:1px;pointer-events:none;opacity:0';
  video.setAttribute('aria-hidden', 'true');
  video.tabIndex = -1;
  document.body.append(video);
}
