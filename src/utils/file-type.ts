export const isImage = (extension: string): boolean => {
  const imageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg'];
  return imageExtensions.includes(extension.toLowerCase());
};

export const isPDF = (extension: string): boolean => {
  return extension.toLowerCase() === 'pdf';
};

export const isAudio = (extension: string): boolean => {
  const audioExtensions = ['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg'];
  return audioExtensions.includes(extension.toLowerCase());
};

export const isVideo = (extension: string): boolean => {
  const videoExtensions = ['mp4', 'avi', 'mov', 'mkv', 'wmv', 'flv', 'webm'];
  return videoExtensions.includes(extension.toLowerCase());
};