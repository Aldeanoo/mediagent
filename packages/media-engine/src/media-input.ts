// Standalone media containers only. Playlist and concat demuxers can open other paths.
export const mediaInput = [
  "-protocol_whitelist", "file,pipe",
  "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg,mp3,wav,aac,flac,ogg,image2,jpeg_pipe,png_pipe,webp_pipe,avif,heif,bmp_pipe,tiff_pipe",
];
