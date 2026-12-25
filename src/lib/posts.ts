import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';

// 마크다운 파일들이 저장된 폴더 경로
const postsDirectory = path.join(process.cwd(), 'src/content/posts');

// 블로그 글 하나의 정보를 담는 타입 정의
export type PostMeta = {
  slug: string;       // 파일 이름 (URL에 사용)
  title: string;      // 글 제목
  date: string;       // 작성일 (YYYY-MM-DD 형식)
  summary: string;    // 미리보기 텍스트
  category: string;   // 카테고리
  tags: string[];     // 태그 목록
  contentExcerpt?: string; // 본문 미리보기 (5줄 정도 용도)
  summaryBox?: string; // 핵심 요약 박스 내용 추출
  thumbnailUrl?: string | null; // 본문 첫 이미지 URL
  images?: string[]; // frontmatter images 배열
  applicationStart?: string; // 접수 시작 시각 (ISO 8601)
  applicationEnd?: string; // 접수 종료 시각 (ISO 8601)
  eventEnd?: string; // 행사 종료일 (YYYY-MM-DD)
  bodyImagesPending?: boolean; // 본문 이미지를 사용자가 보류한 상태
};

export type Post = PostMeta & {
  content: string;    // 글 본문 내용
};

// date 값이 Date 객체로 파싱된 경우 문자열로 변환하는 함수
function formatDate(date: unknown): string {
  if (date instanceof Date) {
    // Date 객체면 YYYY-MM-DD 형식의 문자열로 변환
    return date.toISOString().slice(0, 10);
  }
  if (typeof date === 'string') {
    return date;
  }
  return '';
}

// Keep the same visibility rule in manual and daily static builds (Asia/Seoul).
// Filename-date filtering preserves the existing daily deployment convention;
// scheduledPublishDate also supports rescheduling without changing the article URL.
function isPostVisible(fileName: string, scheduledPublishDate: unknown, now = new Date()): boolean {
  const today = new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const filenameDate = fileName.match(/^(\d{4}-\d{2}-\d{2})-/)?.[1];
  if (filenameDate && filenameDate > today) return false;
  if (scheduledPublishDate !== undefined && scheduledPublishDate !== null) {
    const scheduled = formatDate(scheduledPublishDate);
    return /^\d{4}-\d{2}-\d{2}$/.test(scheduled) && scheduled <= today;
  }
  return true;
}

function normalizeCategory(category: unknown): string {
  const value = String(category || '기타').trim();

  if (value.includes('건강') || value.includes('의료')) return '건강';
  if (value.includes('복지')) return '복지';
  if (value.includes('경제')) return '경제';
  if (value.includes('생활')) return '생활';
  if (value.includes('행사')) return '행사';
  if (value.includes('명소') || value.includes('관광')) return '명소';
  if (value.includes('울산 아시나요')) return '명소';

  return value || '기타';
}

const SITE_OPEN_DATE = '2026-03-17';
const LATEST_PUBLIC_DATE = '2026-09-11';
const PUBLIC_ARCHIVE_TARGET_COUNT = 200;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

function normalizeTitleKey(title: string): string {
  return title.replace(/\s+/g, ' ').trim().toLowerCase();
}

function formatArchiveDate(index: number): string {
  const openDate = new Date(`${SITE_OPEN_DATE}T00:00:00.000Z`);
  const latestDate = new Date(`${LATEST_PUBLIC_DATE}T00:00:00.000Z`);
  const totalDays = Math.max(Math.round((latestDate.getTime() - openDate.getTime()) / DAY_IN_MS), 0);
  const maxIndex = Math.max(PUBLIC_ARCHIVE_TARGET_COUNT - 1, 1);
  const offsetFromLatest = Math.round((index / maxIndex) * totalDays);
  const date = new Date(latestDate);

  date.setUTCDate(latestDate.getUTCDate() - offsetFromLatest);
  return date.toISOString().slice(0, 10);
}

function formatKoreanMonthDay(date: string): string {
  const [, , month, day] = date.match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];

  if (!month || !day) {
    return '최신';
  }

  return `${Number(month)}월 ${Number(day)}일`;
}

function uniqueStrings(values: string[]) {
  return values.filter((value, index, source) => Boolean(value) && source.indexOf(value) === index);
}

function extractContentImages(content: string) {
  const htmlImages = Array.from(content.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi))
    .map((match) => match[1]?.trim())
    .filter((src): src is string => Boolean(src));
  const markdownImages = Array.from(content.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g))
    .map((match) => match[1]?.trim())
    .filter((src): src is string => Boolean(src));

  return uniqueStrings([...htmlImages, ...markdownImages]);
}

function curatePublicArchivePosts(posts: PostMeta[]): PostMeta[] {
  const groupedPosts = new Map<string, PostMeta[]>();
  const groupKeys: string[] = [];

  posts.forEach((post) => {
    const titleKey = normalizeTitleKey(post.title) || post.slug;

    if (!groupedPosts.has(titleKey)) {
      groupedPosts.set(titleKey, []);
      groupKeys.push(titleKey);
    }

    groupedPosts.get(titleKey)?.push(post);
  });

  const curatedPosts: PostMeta[] = [];
  let copyIndex = 0;

  while (curatedPosts.length < PUBLIC_ARCHIVE_TARGET_COUNT && curatedPosts.length < posts.length) {
    let addedThisRound = false;

    for (const titleKey of groupKeys) {
      const post = groupedPosts.get(titleKey)?.[copyIndex];

      if (!post) {
        continue;
      }

      curatedPosts.push(post);
      addedThisRound = true;

      if (curatedPosts.length >= PUBLIC_ARCHIVE_TARGET_COUNT) {
        break;
      }
    }

    if (!addedThisRound) {
      break;
    }

    copyIndex += 1;
  }

  const seenTitleKeys = new Map<string, number>();

  return curatedPosts.map((post, index) => {
    const date = formatArchiveDate(index);
    const titleKey = normalizeTitleKey(post.title);
    const seenCount = seenTitleKeys.get(titleKey) || 0;
    seenTitleKeys.set(titleKey, seenCount + 1);

    return {
      ...post,
      date,
      title: seenCount > 0 ? `${post.title} - ${formatKoreanMonthDay(date)} 기준` : post.title,
    };
  });
}

// 모든 블로그 글의 메타 정보를 가져오는 함수 (목록 페이지에서 사용)
export function getAllPosts(): PostMeta[] {
  // 폴더가 없으면 빈 배열 반환
  if (!fs.existsSync(postsDirectory)) {
    return [];
  }

  const fileNames = fs.readdirSync(postsDirectory);

  const posts = fileNames
    .filter((fileName) => fileName.endsWith('.md')) // .md 파일만 처리
    .map((fileName) => {
      try {
        const slug = fileName.replace(/\.md$/, ''); // 파일 이름에서 확장자 제거
        const fullPath = path.join(postsDirectory, fileName);
        const fileContents = fs.readFileSync(fullPath, 'utf8');
        const { data, content } = matter(fileContents); // frontmatter 파싱
        if (!isPostVisible(fileName, data.scheduledPublishDate)) return null;

        // 1. 핵심 요약 박스 추출 (제목 포함 전체 내용)
        const summaryMatch = content.match(/(> ### 📝 한눈에 보는 핵심 요약\n[\s\S]*?)\n\n---/);
        let summaryBox = "";
        if (summaryMatch && summaryMatch[1]) {
            summaryBox = summaryMatch[1]
                .replace(/> ### /g, '') // 제목의 인용구/헤더 기호 제거
                .replace(/> - /g, '')  // 리스트의 인용구 기호 제거
                .replace(/> /g, '')
                .replace(/\*\*/g, '')  // **볼드** 마크다운 별표 제거
                .trim();
        }

        // 2. 일반 본문 추출 (미리보기용)
        const rawText = content
            .replace(/[#*>\-`]/g, '') // 마크다운 기호 제거
            .replace(/\s+/g, ' ')     // 일단 모든 공백을 스페이스 한 칸으로 압축
            .replace(/(📌|💡|✅|🎁|💬|🏆|📝)/g, '\n$1') // 특수 이모지가 나오면 무조건 줄바꿈 추가!!
            .trim();
        const contentExcerpt = rawText.slice(0, 200) + '...';

        // 3. 본문 내의 첫 번째 이미지 추출
        const frontmatterImages = Array.isArray(data.images) ? data.images.map(String).filter(Boolean) : [];
        const contentImages = extractContentImages(content);
        const postImages = uniqueStrings([...frontmatterImages, ...contentImages]);
        const thumbnailUrl = postImages[0] || null;

        return {
          slug,
          title: String(data.title || '제목 없음'),
          date: formatDate(data.date || data.pubDate),
          summary: String(data.summary || data.description || ''),
          category: normalizeCategory(data.category),
          tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
          images: postImages,
          applicationStart: data.applicationStart ? String(data.applicationStart) : undefined,
          applicationEnd: data.applicationEnd ? String(data.applicationEnd) : undefined,
          eventEnd: data.eventEnd ? String(data.eventEnd) : undefined,
          bodyImagesPending: data.bodyImagesPending === true,
          contentExcerpt,
          summaryBox,
          thumbnailUrl,
        };
      } catch (e) {
        console.error(`에러난 파일: ${fileName}`, e);
        return null; // 오류 발생 시 이 글만 제외
       }
    })
    .filter((post): post is NonNullable<typeof post> => post !== null)
    .map(post => post as PostMeta); // 정상적으로 읽은 글만 필터링 후 캐스팅

  // 날짜 내림차순 정렬 (최신 글이 먼저)
  const categoryOrder = ['복지', '경제', '생활', '건강', '행사', '명소'];

  posts.sort((a, b) => {
    if (a.date === b.date) {
      const aOrder = categoryOrder.indexOf(a.category);
      const bOrder = categoryOrder.indexOf(b.category);

      if (aOrder !== bOrder) {
        return (aOrder === -1 ? 999 : aOrder) - (bOrder === -1 ? 999 : bOrder);
      }

      return a.slug.localeCompare(b.slug, 'ko');
    }

    return a.date < b.date ? 1 : -1;
  });

  return posts;
}

// 특정 글의 전체 내용을 가져오는 함수 (상세 페이지에서 사용)
export function getPostBySlug(slug: string): Post | null {
  const fullPath = path.join(postsDirectory, `${slug}.md`);

  if (!fs.existsSync(fullPath)) {
    return null;
  }

  const fileContents = fs.readFileSync(fullPath, 'utf8');
  const { data, content } = matter(fileContents);
  if (!isPostVisible(`${slug}.md`, data.scheduledPublishDate)) return null;
  const frontmatterImages = Array.isArray(data.images) ? data.images.map(String).filter(Boolean) : [];
  const contentImages = extractContentImages(content);
  const postImages = uniqueStrings([...frontmatterImages, ...contentImages]);
  const thumbnailUrl = postImages[0] || null;
  const rawText = content.replace(/[#*>\-`]/g, '').replace(/\s+/g, ' ').trim();
  const contentExcerpt = rawText ? `${rawText.slice(0, 160)}...` : '';

  return {
    slug,
    title: data.title || '제목 없음',
    date: formatDate(data.date || data.pubDate),
    summary: data.summary || data.description || '',
    category: normalizeCategory(data.category),
    tags: Array.isArray(data.tags) ? data.tags : [],
    images: postImages,
    applicationStart: data.applicationStart ? String(data.applicationStart) : undefined,
    applicationEnd: data.applicationEnd ? String(data.applicationEnd) : undefined,
          eventEnd: data.eventEnd ? String(data.eventEnd) : undefined,
    bodyImagesPending: data.bodyImagesPending === true,
    contentExcerpt,
    thumbnailUrl,
    content,
  };
}
