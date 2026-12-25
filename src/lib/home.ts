export interface Social {
  name: string;
  icon: string;
  url?: string;
  encodedEmail?: string;
  label?: string;
  title?: string;
}
export interface HomeData {
  profile: { name: string; bio: string; avatar: string };
  socials: Social[];
  blogUrl: string;
  logo: string;
  defaultWallpaper: { desktop: { video: string; poster: string }; mobile: { video: string; poster: string } };
  wallpapers: { desktop: string[]; mobile: string[] };
  tracks: { id: string; name: string; artist: string; url: string; cover: string; lrc?: string }[];
  accentHue: number;
}
export type IconData = { body: string; width: number; height: number };

export type WallpaperDevice = keyof HomeData['wallpapers'];

export interface WallpaperDisplayEntry {
  display: string;
  sourceSha256: string;
  displaySha256: string;
  sourceBytes: number;
  displayBytes: number;
  sourceWidth: number;
  sourceHeight: number;
  displayWidth: number;
  displayHeight: number;
}

export type WallpaperDisplayManifest = {
  version: number;
  originals: Record<string, string>;
} & Record<WallpaperDevice, Record<string, WallpaperDisplayEntry>>;

export function resolveHomeWallpapers(
  home: HomeData,
  displayManifest: Record<WallpaperDevice, Record<string, Pick<WallpaperDisplayEntry, 'display'>>>,
): HomeData {
  return {
    ...home,
    wallpapers: {
      desktop: home.wallpapers.desktop.map(url => displayManifest.desktop[url]?.display ?? url),
      mobile: home.wallpapers.mobile.map(url => displayManifest.mobile[url]?.display ?? url),
    },
  };
}
