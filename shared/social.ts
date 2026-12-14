export type SocialItem = {
  id: string;
  actor: "user" | "hinata";
  content: string;
  created: number;
  post: string | null;
  parent: string | null;
  translation: string | null;
  photo: number;
  photoUrl?: string;
  saved: number;
  mock: number;
};
export type FeedData = {
  items: SocialItem[];
  likes: { post: string; actor: string }[];
  auto: boolean;
  name: string;
  avatar: string;
  replyLimit: number;
  pending: string[];
  lastError: string;
};
