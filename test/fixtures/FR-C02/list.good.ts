const ALLOWED_ORIGINS = ['https://app.example.com'];
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true }));
export function middleware(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  const res = NextResponse.next();
  if (ALLOWED_ORIGINS.includes(origin)) res.headers.set('Access-Control-Allow-Origin', req.headers.get('origin'));
  res.headers.set('Access-Control-Allow-Credentials', 'true');
  return res;
}
