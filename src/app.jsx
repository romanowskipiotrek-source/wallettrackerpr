// Portfolio Manager - application code
// Edit this file, then run `npm run build` (Netlify does this automatically on deploy).
// React, ReactDOM, Chart, ChartDataLabels and supabase are provided as globals by src/vendor.js.

const { useState, useEffect, useMemo } = React;

// ============================================================
// SUPABASE CONFIGURATION
// ============================================================
const SUPABASE_URL = 'https://ymsvtzunvoxwfqszyjri.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inltc3Z0enVudm94d2Zxc3p5anJpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5OTA4NDUsImV4cCI6MjA4ODU2Njg0NX0.N3FcOXWa4hvmuFoPFTu_cMVLHA0UjSR7V_QPd81YyVA';

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ============================================================
// SMART CORS PROXY - Auto-detects environment
// ============================================================
// Local (file://) → External proxy (works with origin: null)
// Production (Netlify) → Our Netlify Function (reliable, fast)

const getCorsProxy = () => {
  const protocol = window.location.protocol;
  const hostname = window.location.hostname;
  
  // Check if running from file:// protocol
  if (protocol === 'file:') {
    // Local file: Use cors.bridged.cc (free, works with origin: null)
    console.log('🏠 Local file detected - using cors.bridged.cc proxy');
    return 'https://cors.bridged.cc/';
  } 
  // Check if on Netlify
  else if (hostname.includes('netlify.app')) {
    // Netlify: Use our own function (same domain, no CORS!)
    console.log('🌐 Netlify detected - using Netlify Function proxy');
    return '/.netlify/functions/cors-proxy?url=';
  }
  // Any other web server (localhost, etc.)
  else {
    // Use cors.bridged.cc as fallback
    console.log('🖥️ Web server detected - using cors.bridged.cc proxy');
    return 'https://cors.bridged.cc/';
  }
};

const CORS_PROXY = getCorsProxy();

// Initialize dark mode
const savedTheme = localStorage.getItem('portfolio_theme') || 'dark';
if (savedTheme === 'dark') {
  document.documentElement.classList.add('dark');
}

const PortfolioManager = () => {
  // ============================================================
  // AUTHENTICATION STATE
  // ============================================================
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState('login'); // 'login' or 'signup'
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');

  // Check authentication status on mount
  useEffect(() => {
    checkUser();
    
    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    
    return () => subscription.unsubscribe();
  }, []);

  const checkUser = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user);
    } catch (error) {
      console.error('Auth check error:', error);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthError('');
    
    try {
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: authEmail,
          password: authPassword
        });
        
        if (error) throw error;
        
        if (data.user && !data.session) {
          setAuthError('Please check your email to confirm your account');
          return;
        }
        
        setShowAuthModal(false);
        setAuthEmail('');
        setAuthPassword('');
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: authEmail,
          password: authPassword
        });
        
        if (error) throw error;
        
        setShowAuthModal(false);
        setAuthEmail('');
        setAuthPassword('');
      }
    } catch (error) {
      setAuthError(error.message);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  // Asset types - fixed list
  const assetTypes = [
    'Precious Metals',
    'Uranium',
    'Stocks (PL)',
    'Stocks (Global)',
    'Bond',
    'Crypto',
    'Cash'
  ];

  // Precious Metals sub-types
  const preciousMetalsSubTypes = [
    'Gold',
    'Silver',
    'Platinum',
    'Palladium'
  ];

  // Tags - can assign multiple to a position
  const availableTags = [
    'IKE',
    'IKZE',
    'OKI',
    'SPOT'
  ];

  // ============================================================
  // CURRENCIES & EXCHANGE RATES
  // A position's avgPrice and currentPrice are in its own currency (pos.currency).
  // fxRates[CODE] = how many PLN one unit of that currency is worth.
  // ============================================================
  const SUPPORTED_CURRENCIES = ['PLN', 'USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'SEK', 'NOK', 'DKK', 'CZK', 'HUF', 'HKD'];
  const CURRENCY_SYMBOLS = { USD: '$', EUR: '€', GBP: '£' };
  // Used only until rates have been fetched once; after that the last fetched rates are kept
  const FALLBACK_FX = { PLN: 1, USD: 4.0, EUR: 4.3, GBP: 5.0, CHF: 4.5 };

  const readSavedFx = () => {
    try { return JSON.parse(localStorage.getItem('fx_rates') || 'null'); } catch (e) { return null; }
  };
  const [fxRates, setFxRates] = useState(() => {
    const saved = readSavedFx();
    return saved && saved.rates && saved.rates.USD ? { ...FALLBACK_FX, ...saved.rates, PLN: 1 } : FALLBACK_FX;
  });
  const [fxUpdatedAt, setFxUpdatedAt] = useState(() => (readSavedFx() || {}).updatedAt || null);
  // Kept for figures that are always in USD (e.g. dividend data for US stocks)
  const usdToPlnRate = fxRates.USD;

  // Positions saved before currencies could be chosen got 'USD' for everything except Polish stocks.
  // For those, the exchange suffix tells the real currency (the old price fetch already assumed these).
  const LEGACY_SUFFIX_CURRENCY = { PL: 'PLN', WA: 'PLN', DE: 'EUR', MI: 'EUR' };

  // Currency of a position or watchlist item
  const getCurrency = (item) => {
    if (!item) return 'USD';
    const stored = item.currency ? String(item.currency).toUpperCase() : '';
    if (item.fxv && stored) return stored; // chosen or confirmed since multi-currency support
    const suffix = item.symbol && item.symbol.includes('.') ? item.symbol.split('.').pop().toUpperCase() : '';
    if ((!stored || stored === 'USD') && LEGACY_SUFFIX_CURRENCY[suffix]) return LEGACY_SUFFIX_CURRENCY[suffix];
    if (stored) return stored;
    return ['Stocks (PL)', 'Stocks (Poland)', 'Cash', 'Crypto'].includes(item.type) ? 'PLN' : 'USD';
  };

  // How the app valued a position before multi-currency support: PLN for Polish listings, USD for everything else
  const legacyCurrency = (item) =>
    (item.currency === 'PLN' || (item.symbol && item.symbol.includes('.PL'))) ? 'PLN' : 'USD';
  // Currency the position was valued in before (for the one-time currency review)
  const currencyBefore = (item) => {
    if (item.currencyBefore) return item.currencyBefore;
    const stored = item.currency ? String(item.currency).toUpperCase() : '';
    return ['', 'USD', 'PLN'].includes(stored) ? legacyCurrency(item) : stored;
  };

  // Suggested currency for a new position, from its symbol suffix and type
  const SUFFIX_CURRENCY = {
    PL: 'PLN', WA: 'PLN', US: 'USD', CRYPTO: 'USD',
    DE: 'EUR', F: 'EUR', MI: 'EUR', PA: 'EUR', AS: 'EUR', MC: 'EUR', BR: 'EUR', LS: 'EUR', VI: 'EUR', HE: 'EUR', IR: 'EUR',
    UK: 'GBP', L: 'GBP', SW: 'CHF', TO: 'CAD', V: 'CAD', AX: 'AUD', T: 'JPY', ST: 'SEK', OL: 'NOK', CO: 'DKK', PR: 'CZK', HK: 'HKD'
  };
  const symbolSuffix = (symbol) => symbol && symbol.includes('.') ? symbol.split('.').pop().toUpperCase() : '';

  // Crypto positions: a symbol with an exchange suffix (e.g. IBIT.US, BTCE.DE) is a crypto ETF/ETP,
  // priced like a stock. '.CRYPTO' or no suffix (e.g. BTC) is the coin itself, tracked as a total value.
  const EXCHANGE_SUFFIXES = Object.keys(SUFFIX_CURRENCY).filter(k => k !== 'CRYPTO');
  const isCryptoFundSymbol = (symbol) => EXCHANGE_SUFFIXES.includes(symbolSuffix(symbol));
  const isCryptoFund = (item) => !!item && item.type === 'Crypto' && isCryptoFundSymbol(item.symbol);
  // Cash and crypto coins are a single total value: no quantity/price and no price fetching
  const isValueOnly = (item) => !!item && (item.type === 'Cash' || (item.type === 'Crypto' && !isCryptoFundSymbol(item.symbol)));

  const guessCurrency = (symbol, type) => {
    if (type === 'Crypto' && isCryptoFundSymbol(symbol)) return SUFFIX_CURRENCY[symbolSuffix(symbol)];
    if (['Stocks (PL)', 'Stocks (Poland)', 'Cash', 'Crypto'].includes(type)) return 'PLN';
    return SUFFIX_CURRENCY[symbolSuffix(symbol)] || 'USD';
  };

  const fxRate = (currency) => {
    const code = (currency || 'PLN').toUpperCase();
    return fxRates[code] != null ? fxRates[code] : null;
  };
  // Amount in PLN; second argument is a position/watchlist item or a currency code
  const toPLN = (amount, itemOrCurrency) => {
    const code = typeof itemOrCurrency === 'string' ? itemOrCurrency : getCurrency(itemOrCurrency);
    const rate = fxRate(code);
    if (rate == null) console.warn(`⚠️ No exchange rate for ${code} yet`);
    return (Number(amount) || 0) * (rate == null ? 1 : rate);
  };
  const convertCurrency = (amount, from, to) => {
    if (!from || !to || from === to) return amount;
    const a = fxRate(from), b = fxRate(to);
    return a == null || b == null ? amount : amount * a / b;
  };
  // "$12.30", "€12.30", "£12.30", "12.30 PLN", "12.30 CHF" (numberText is already formatted)
  const withCurrency = (numberText, currency) => {
    const code = (currency || 'PLN').toUpperCase();
    return CURRENCY_SYMBOLS[code] ? `${CURRENCY_SYMBOLS[code]}${numberText}` : `${numberText} ${code}`;
  };
  // Yahoo Finance quote → price in major units (London quotes in pence become pounds) + its currency
  const MINOR_UNITS = { GBp: ['GBP', 100], GBX: ['GBP', 100], ZAc: ['ZAR', 100], ILA: ['ILS', 100] };
  const readYahooMeta = (meta) => {
    if (!meta || !meta.regularMarketPrice) return null;
    const raw = meta.currency || null;
    const minor = raw ? MINOR_UNITS[raw] : null;
    const divisor = minor ? minor[1] : 1;
    return {
      price: meta.regularMarketPrice / divisor,
      prevClose: meta.chartPreviousClose ? meta.chartPreviousClose / divisor : null,
      currency: minor ? minor[0] : (raw ? raw.toUpperCase() : null)
    };
  };

  // Sort positions by type order
  const sortPositionsByType = (positionsToSort) => {
    return [...positionsToSort].sort((a, b) => {
      const indexA = assetTypes.indexOf(a.type);
      const indexB = assetTypes.indexOf(b.type);
      
      // If type not found, put it at the end
      const orderA = indexA === -1 ? 999 : indexA;
      const orderB = indexB === -1 ? 999 : indexB;
      
      return orderA - orderB;
    });
  };

  // Sort positions by selected column
  const sortPositions = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  // Get sorted positions based on sortConfig
  const getSortedPositions = (positionsToSort) => {
    if (!sortConfig.key) {
      return sortPositionsByType(positionsToSort);
    }

    return [...positionsToSort].sort((a, b) => {
      let aValue, bValue;

      switch (sortConfig.key) {
        case 'symbol':
          aValue = (a.symbol || '').toLowerCase();
          bValue = (b.symbol || '').toLowerCase();
          break;
        case 'name':
          aValue = a.name.toLowerCase();
          bValue = b.name.toLowerCase();
          break;
        case 'type':
          aValue = a.type;
          bValue = b.type;
          break;
        case 'subType':
          aValue = a.subType || '';
          bValue = b.subType || '';
          break;
        case 'tags':
          aValue = (a.tags || []).join(',');
          bValue = (b.tags || []).join(',');
          break;
        case 'quantity':
          aValue = a.quantity || 0;
          bValue = b.quantity || 0;
          break;
        case 'currentPrice':
          aValue = a.currentPrice || 0;
          bValue = b.currentPrice || 0;
          break;
        case 'totalValue':
          aValue = toPLN((a.quantity * a.currentPrice) || 0, a);
          bValue = toPLN((b.quantity * b.currentPrice) || 0, b);
          break;
        case 'portfolioPercent':
          // Calculate total portfolio value in PLN
          const totalValuePLN = positionsToSort.reduce((sum, p) => sum + toPLN(p.quantity * p.currentPrice, p), 0);
          // Calculate each position's percentage
          const aValuePLN = toPLN(a.quantity * a.currentPrice, a);
          aValue = totalValuePLN > 0 ? (aValuePLN / totalValuePLN * 100) : 0;
          
          const bValuePLN = toPLN(b.quantity * b.currentPrice, b);
          bValue = totalValuePLN > 0 ? (bValuePLN / totalValuePLN * 100) : 0;
          break;
        case 'change24h':
          const aPriceInfo = displayPriceData[a.symbol];
          const bPriceInfo = displayPriceData[b.symbol];
          aValue = aPriceInfo?.change24h || 0;
          bValue = bPriceInfo?.change24h || 0;
          break;
        default:
          return 0;
      }

      if (aValue < bValue) {
        return sortConfig.direction === 'asc' ? -1 : 1;
      }
      if (aValue > bValue) {
        return sortConfig.direction === 'asc' ? 1 : -1;
      }
      return 0;
    });
  };

  const fallbackTickerDatabase = {
    stock: [
      { symbol: 'AAPL', name: 'Apple Inc.' },
      { symbol: 'MSFT', name: 'Microsoft Corporation' },
      { symbol: 'GOOGL', name: 'Alphabet Inc.' },
      { symbol: 'AMZN', name: 'Amazon.com Inc.' },
      { symbol: 'NVDA', name: 'NVIDIA Corporation' },
      { symbol: 'TSLA', name: 'Tesla Inc.' },
      { symbol: 'META', name: 'Meta Platforms Inc.' },
    ],
    crypto: [
      { symbol: 'BTC', name: 'Bitcoin' },
      { symbol: 'ETH', name: 'Ethereum' },
      { symbol: 'BNB', name: 'Binance Coin' },
      { symbol: 'SOL', name: 'Solana' },
    ],
    bond: [
      { symbol: 'TLT', name: '20+ Year Treasury Bond ETF' },
      { symbol: 'IEF', name: '7-10 Year Treasury Bond ETF' },
      { symbol: 'AGG', name: 'Core US Aggregate Bond ETF' },
    ],
    commodity: [
      { symbol: 'GLD', name: 'Gold ETF' },
      { symbol: 'SLV', name: 'Silver ETF' },
      { symbol: 'USO', name: 'Oil ETF' },
    ],
  };

  const [activeTab, setActiveTab] = useState('cockpit');
  const [loadingPrices, setLoadingPrices] = useState(false);
  const [priceData, setPriceData] = useState({});
  const [lastPriceUpdate, setLastPriceUpdate] = useState(null);
  
  // Dividend data state
  const [dividendData, setDividendData] = useState({});
  const [loadingDividends, setLoadingDividends] = useState(false);
  const [dividendHistoryOpen, setDividendHistoryOpen] = useState(false);
  const [selectedDividendSymbol, setSelectedDividendSymbol] = useState(null);
  const [dividendHistoryData, setDividendHistoryData] = useState(null);
  const [loadingDividendHistory, setLoadingDividendHistory] = useState(false);
  
  // Report generation state
  const [generatingReport, setGeneratingReport] = useState(false);
  const [reportContent, setReportContent] = useState('');
  
  // Precious Metals Market Report state
  const [generatingPMReport, setGeneratingPMReport] = useState(false);
  const [pmReportContent, setPMReportContent] = useState('');
  
  // AI Analysis state
  const [analyzingPosition, setAnalyzingPosition] = useState(null);
  const [aiAnalysis, setAiAnalysis] = useState({});
  const [showAnalysis, setShowAnalysis] = useState(null);
  
  // Theme state - dark by default
  const [theme, setTheme] = useState(() => {
    const savedTheme = localStorage.getItem('portfolio_theme');
    return savedTheme || 'dark';
  });
  
  // Daily Quote state
  const [dailyQuote, setDailyQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(true);
  
  // Embedded quotes collection - no API needed, always works!
  const quotesCollection = [
    { content: "The stock market is filled with individuals who know the price of everything, but the value of nothing.", author: "Philip Fisher" },
    { content: "In investing, what is comfortable is rarely profitable.", author: "Robert Arnott" },
    { content: "The four most dangerous words in investing are: 'This time it's different.'", author: "Sir John Templeton" },
    { content: "Risk comes from not knowing what you're doing.", author: "Warren Buffett" },
    { content: "The biggest risk is not taking any risk.", author: "Mark Zuckerberg" },
    { content: "An investment in knowledge pays the best interest.", author: "Benjamin Franklin" },
    { content: "Do not save what is left after spending; instead spend what is left after saving.", author: "Warren Buffett" },
    { content: "The individual investor should act consistently as an investor and not as a speculator.", author: "Ben Graham" },
    { content: "Price is what you pay. Value is what you get.", author: "Warren Buffett" },
    { content: "Time in the market beats timing the market.", author: "Ken Fisher" },
    { content: "Compound interest is the eighth wonder of the world.", author: "Albert Einstein" },
    { content: "The best investment you can make is in yourself.", author: "Warren Buffett" },
    { content: "Know what you own, and know why you own it.", author: "Peter Lynch" },
    { content: "Wide diversification is only required when investors do not understand what they are doing.", author: "Warren Buffett" },
    { content: "The stock market is a device for transferring money from the impatient to the patient.", author: "Warren Buffett" },
    { content: "Behind every stock is a company. Find out what it's doing.", author: "Peter Lynch" },
    { content: "Investing should be more like watching paint dry or watching grass grow.", author: "Paul Samuelson" },
    { content: "The goal of a successful trader is to make the best trades. Money is secondary.", author: "Alexander Elder" },
    { content: "It's not whether you're right or wrong that's important, but how much money you make when you're right.", author: "George Soros" },
    { content: "Markets can remain irrational longer than you can remain solvent.", author: "John Maynard Keynes" },
    { content: "Success is not final, failure is not fatal: it is the courage to continue that counts.", author: "Winston Churchill" },
    { content: "The best way to predict the future is to create it.", author: "Peter Drucker" },
    { content: "Quality is not an act, it is a habit.", author: "Aristotle" },
    { content: "The only impossible journey is the one you never begin.", author: "Tony Robbins" },
    { content: "Innovation distinguishes between a leader and a follower.", author: "Steve Jobs" }
  ];
  
  // Save theme to localStorage and apply dark class
  useEffect(() => {
    localStorage.setItem('portfolio_theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);
  
  // Select random quote on mount
  React.useEffect(() => {
    // Get random quote from embedded collection
    const randomIndex = Math.floor(Math.random() * quotesCollection.length);
    const selectedQuote = quotesCollection[randomIndex];
    
    setDailyQuote(selectedQuote);
    setQuoteLoading(false);
    
    console.log('📜 Daily quote loaded:', selectedQuote.content);
  }, []);
  
  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };
  
  // Demo mode state (for displaying mock data without affecting real data)
  const [demoMode, setDemoMode] = useState(false);
  
  const toggleDemoMode = () => {
    setDemoMode(!demoMode);
  };
  
  // ============================================================
  // CLOUD SYNC STATE (Supabase)
  // ============================================================
  const [useCloudSync, setUseCloudSync] = useState(() => {
    const saved = localStorage.getItem('portfolio_use_cloud_sync');
    return saved === 'true';
  });
  
  const toggleCloudSync = async () => {
    const newValue = !useCloudSync;
    setUseCloudSync(newValue);
    localStorage.setItem('portfolio_use_cloud_sync', newValue.toString());
    
    if (newValue && user) {
      // When enabling cloud sync, offer to import data
      if (confirm('Would you like to import your current data to the cloud?')) {
        await migrateToCloud();
      }
    }
  };
  
  // ============================================================
  // SUPABASE HELPER FUNCTIONS
  // ============================================================
  
  // Positions
  const loadPositionsFromCloud = async () => {
    if (!user) return [];
    const { data, error } = await supabase
      .from('positions')
      .select('*')
      .order('symbol');
    if (error) {
      console.error('Error loading positions:', error);
      return [];
    }
    // Convert from database format to app format
    return (data || []).map(p => ({
      id: p.id.toString(),
      symbol: p.symbol,
      name: p.name,
      type: p.type,
      subType: p.sub_type,
      quantity: parseFloat(p.quantity),
      avgPrice: parseFloat(p.average_price),
      currentPrice: parseFloat(p.average_price), // Will be updated by price fetch
      currency: p.currency,
      tags: p.tags || [],
      dividendPerShare: p.dividend_per_share ? parseFloat(p.dividend_per_share) : null,
      nextDividendDate: p.next_dividend_date
    }));
  };
  
  const savePositionToCloud = async (position) => {
    if (!user) return;
    const { data, error } = await supabase
      .from('positions')
      .insert([{
        user_id: user.id,
        symbol: position.symbol,
        name: position.name,
        type: position.type,
        sub_type: position.subType,
        quantity: position.quantity,
        average_price: position.avgPrice,
        currency: position.currency || 'USD',
        tags: position.tags || [],
        dividend_per_share: position.dividendPerShare,
        next_dividend_date: position.nextDividendDate
      }])
      .select();
    if (error) console.error('Error saving position:', error);
    return data?.[0];
  };
  
  const updatePositionInCloud = async (id, updates) => {
    if (!user) return;
    const dbUpdates = {};
    if (updates.symbol) dbUpdates.symbol = updates.symbol;
    if (updates.name) dbUpdates.name = updates.name;
    if (updates.type) dbUpdates.type = updates.type;
    if (updates.subType !== undefined) dbUpdates.sub_type = updates.subType;
    if (updates.quantity !== undefined) dbUpdates.quantity = updates.quantity;
    if (updates.avgPrice !== undefined) dbUpdates.average_price = updates.avgPrice;
    if (updates.currency) dbUpdates.currency = updates.currency;
    if (updates.tags) dbUpdates.tags = updates.tags;
    if (updates.dividendPerShare !== undefined) dbUpdates.dividend_per_share = updates.dividendPerShare;
    if (updates.nextDividendDate !== undefined) dbUpdates.next_dividend_date = updates.nextDividendDate;
    
    const { error } = await supabase
      .from('positions')
      .update(dbUpdates)
      .eq('id', id);
    if (error) console.error('Error updating position:', error);
  };
  
  const deletePositionFromCloud = async (id) => {
    if (!user) return;
    const { error } = await supabase
      .from('positions')
      .delete()
      .eq('id', id);
    if (error) console.error('Error deleting position:', error);
  };
  
  // Clear all user's data from cloud (for clean import)
  const clearAllCloudData = async () => {
    if (!user) return;
    
    console.log('🗑️ Clearing all cloud data for user...');
    
    try {
      // Delete all user's data from each table
      await Promise.all([
        supabase.from('positions').delete().eq('user_id', user.id),
        supabase.from('value_snapshots').delete().eq('user_id', user.id),
        supabase.from('calendar_items').delete().eq('user_id', user.id),
        supabase.from('watchlist').delete().eq('user_id', user.id),
        supabase.from('accounts').delete().eq('user_id', user.id),
        supabase.from('chat_messages').delete().eq('user_id', user.id)
      ]);
      
      console.log('✅ All cloud data cleared');
    } catch (error) {
      console.error('Error clearing cloud data:', error);
      throw error;
    }
  };
  
  // Value Snapshots
  const loadSnapshotsFromCloud = async () => {
    if (!user) return [];
    const { data, error } = await supabase
      .from('value_snapshots')
      .select('*')
      .order('date');
    if (error) {
      console.error('Error loading snapshots:', error);
      return [];
    }
    return (data || []).map((s, index) => ({
      id: Date.now() + index, // Generate unique ID for each snapshot
      date: s.date,
      value: parseFloat(s.value),
      note: s.note
    }));
  };
  
  const saveSnapshotToCloud = async (snapshot) => {
    if (!user) return;
    const { error } = await supabase
      .from('value_snapshots')
      .insert([{
        user_id: user.id,
        date: snapshot.date,
        value: snapshot.value,
        note: snapshot.note
      }]);
    if (error) console.error('Error saving snapshot:', error);
  };
  
  const deleteSnapshotFromCloud = async (date) => {
    if (!user) return;
    const { error } = await supabase
      .from('value_snapshots')
      .delete()
      .eq('date', date)
      .eq('user_id', user.id);
    if (error) console.error('Error deleting snapshot:', error);
  };
  
  // Calendar Items
  const loadCalendarFromCloud = async () => {
    if (!user) return [];
    const { data, error } = await supabase
      .from('calendar_items')
      .select('*')
      .order('date');
    if (error) {
      console.error('Error loading calendar:', error);
      return [];
    }
    return (data || []).map(c => ({
      id: c.id.toString(),
      type: c.type,
      date: c.date,
      title: c.title,
      symbol: c.symbol,
      remarks: c.remarks
    }));
  };
  
  const saveCalendarToCloud = async (item) => {
    if (!user) return;
    const { error } = await supabase
      .from('calendar_items')
      .insert([{
        user_id: user.id,
        type: item.type,
        date: item.date,
        title: item.title,
        symbol: item.symbol,
        remarks: item.remarks
      }]);
    if (error) console.error('Error saving calendar item:', error);
  };
  
  const deleteCalendarFromCloud = async (id) => {
    if (!user) return;
    const { error } = await supabase
      .from('calendar_items')
      .delete()
      .eq('id', id);
    if (error) console.error('Error deleting calendar item:', error);
  };
  
  // Watchlist
  const loadWatchlistFromCloud = async () => {
    if (!user) return [];
    const { data, error } = await supabase
      .from('watchlist')
      .select('*')
      .order('symbol');
    if (error) {
      console.error('Error loading watchlist:', error);
      return [];
    }
    return (data || []).map(w => ({
      id: w.id.toString(),
      symbol: w.symbol,
      name: w.name,
      type: w.type,
      subType: w.sub_type
    }));
  };
  
  const saveWatchlistToCloud = async (item) => {
    if (!user) return;
    const { error } = await supabase
      .from('watchlist')
      .insert([{
        user_id: user.id,
        symbol: item.symbol,
        name: item.name,
        type: item.type,
        sub_type: item.subType
      }]);
    if (error) console.error('Error saving watchlist item:', error);
  };
  
  const deleteWatchlistFromCloud = async (id) => {
    if (!user) return;
    const { error} = await supabase
      .from('watchlist')
      .delete()
      .eq('id', id);
    if (error) console.error('Error deleting watchlist item:', error);
  };
  
  // API Keys Management
  const loadApiKeysFromCloud = async () => {
    if (!user) return null;
    const { data, error } = await supabase
      .from('api_keys')
      .select('*')
      .eq('user_id', user.id)
      .single();
    
    if (error) {
      if (error.code === 'PGRST116') {
        // No API keys found, return empty
        return null;
      }
      console.error('Error loading API keys:', error);
      return null;
    }
    
    return {
      finnhub: data.finnhub_key || '',
      alphaVantage: data.alpha_vantage_key || '',
      gemini: data.gemini_key || '',
      groq: data.groq_key || ''
    };
  };
  
  const saveApiKeysToCloud = async (keys) => {
    if (!user) return;
    
    // Check if record exists
    const { data: existing } = await supabase
      .from('api_keys')
      .select('id')
      .eq('user_id', user.id)
      .single();
    
    const apiKeyData = {
      user_id: user.id,
      finnhub_key: keys.finnhub || '',
      alpha_vantage_key: keys.alphaVantage || '',
      gemini_key: keys.gemini || '',
      groq_key: keys.groq || '',
      updated_at: new Date().toISOString()
    };
    
    if (existing) {
      // Update existing
      const { error } = await supabase
        .from('api_keys')
        .update(apiKeyData)
        .eq('user_id', user.id);
      if (error) console.error('Error updating API keys:', error);
    } else {
      // Insert new
      const { error } = await supabase
        .from('api_keys')
        .insert([apiKeyData]);
      if (error) console.error('Error saving API keys:', error);
    }
    
    setApiKeysLastSynced(new Date());
  };
  
  const syncApiKeys = async () => {
    if (!user) return;
    
    try {
      // Load from cloud
      const cloudKeys = await loadApiKeysFromCloud();
      
      if (cloudKeys) {
        // Update local state and localStorage
        setApiKeys(cloudKeys);
        localStorage.setItem('apiKeys', JSON.stringify(cloudKeys));
        setApiKeysLastSynced(new Date());
        console.log('✅ API keys synced from cloud');
      } else {
        // No cloud keys, push local to cloud if we have any
        const localKeys = getInitialApiKeys();
        if (localKeys.finnhub || localKeys.alphaVantage || localKeys.gemini || localKeys.groq) {
          await saveApiKeysToCloud(localKeys);
          console.log('✅ Local API keys pushed to cloud');
        }
      }
    } catch (error) {
      console.error('Error syncing API keys:', error);
    }
  };
  
  // Save API keys (both localStorage and cloud)
  const saveApiKeys = async (keys) => {
    // Save to localStorage
    localStorage.setItem('apiKeys', JSON.stringify(keys));
    setApiKeys(keys);
    
    // Save to cloud
    await saveApiKeysToCloud(keys);
  };
  
  // Accounts
  const loadAccountsFromCloud = async () => {
    if (!user) return [];
    const { data, error } = await supabase
      .from('accounts')
      .select('*')
      .order('name');
    if (error) {
      console.error('Error loading accounts:', error);
      return [];
    }
    return (data || []).map(a => ({
      id: a.id,
      name: a.name,
      type: a.type,
      institution: a.institution,
      accountNumber: a.account_number
    }));
  };
  
  const saveAccountToCloud = async (account) => {
    if (!user) return;
    const { error } = await supabase
      .from('accounts')
      .insert([{
        user_id: user.id,
        name: account.name,
        type: account.type,
        institution: account.institution,
        account_number: account.accountNumber
      }]);
    if (error) console.error('Error saving account:', error);
  };
  
  const deleteAccountFromCloud = async (id) => {
    if (!user) return;
    const { error } = await supabase
      .from('accounts')
      .delete()
      .eq('id', id);
    if (error) console.error('Error deleting account:', error);
  };
  
  // Chat Messages
  const loadChatFromCloud = async () => {
    if (!user) return [];
    const { data, error } = await supabase
      .from('chat_messages')
      .select('*')
      .order('timestamp');
    if (error) {
      console.error('Error loading chat:', error);
      return [];
    }
    return (data || []).map(c => ({
      role: c.role,
      content: c.content,
      timestamp: c.timestamp
    }));
  };
  
  const saveChatToCloud = async (message) => {
    if (!user) return;
    const { error } = await supabase
      .from('chat_messages')
      .insert([{
        user_id: user.id,
        role: message.role,
        content: message.content,
        timestamp: message.timestamp || new Date().toISOString()
      }]);
    if (error) console.error('Error saving chat message:', error);
  };
  
  const clearChatInCloud = async () => {
    if (!user) return;
    const { error } = await supabase
      .from('chat_messages')
      .delete()
      .eq('user_id', user.id);
    if (error) console.error('Error clearing chat:', error);
  };
  
  // Debug function to check localStorage contents
  const debugLocalStorage = () => {
    console.log('=== LOCAL STORAGE DEBUG ===');
    console.log('portfolio_positions:', localStorage.getItem('portfolio_positions'));
    console.log('portfolio_snapshots:', localStorage.getItem('portfolio_snapshots'));
    console.log('portfolio_calendar_items:', localStorage.getItem('portfolio_calendar_items'));
    console.log('watchlist:', localStorage.getItem('watchlist'));
    console.log('portfolio_accounts:', localStorage.getItem('portfolio_accounts'));
    console.log('portfolio_chat_messages:', localStorage.getItem('portfolio_chat_messages'));
    console.log('=========================');
  };
  
  // Migration function
  const migrateToCloud = async () => {
    if (!user) {
      alert('Please log in first');
      return;
    }
    
    // Debug: Check what's in localStorage
    console.log('=== MIGRATION DEBUG - BEFORE ===');
    debugLocalStorage();
    
    if (!confirm('⚠️ IMPORTANT: This will:\n\n1. DELETE all your existing cloud data\n2. Upload fresh data from localStorage\n\nYour localStorage will NOT be affected.\nCloud data will match localStorage exactly.\n\nContinue?')) {
      return;
    }
    
    try {
      let progress = 'Starting migration...\n\n';
      
      // STEP 0: Clear all existing cloud data
      progress += '🗑️ Clearing existing cloud data...\n';
      console.log(progress);
      await clearAllCloudData();
      progress += '✅ Cloud data cleared\n\n';
      
      // 1. Migrate positions
      const localPositions = JSON.parse(localStorage.getItem('portfolio_positions') || '[]');
      console.log('📊 Read from localStorage:', localPositions.length, 'positions');
      console.log('Sample position:', localPositions[0]);
      progress += `📊 Migrating ${localPositions.length} positions...\n`;
      for (const pos of localPositions) {
        await savePositionToCloud(pos);
      }
      progress += `✅ ${localPositions.length} positions migrated\n\n`;
      
      // 2. Migrate snapshots
      const localSnapshots = JSON.parse(localStorage.getItem('portfolio_snapshots') || '[]');
      console.log('📈 Read from localStorage:', localSnapshots.length, 'snapshots');
      console.log('Sample snapshot:', localSnapshots[0]);
      progress += `📈 Migrating ${localSnapshots.length} value snapshots...\n`;
      for (const snap of localSnapshots) {
        await saveSnapshotToCloud(snap);
      }
      progress += `✅ ${localSnapshots.length} snapshots migrated\n\n`;
      
      // 3. Migrate calendar
      const localCalendar = JSON.parse(localStorage.getItem('portfolio_calendar_items') || '[]');
      console.log('📅 Read from localStorage:', localCalendar.length, 'calendar items');
      console.log('Sample calendar item:', localCalendar[0]);
      progress += `📅 Migrating ${localCalendar.length} calendar items...\n`;
      for (const item of localCalendar) {
        await saveCalendarToCloud(item);
      }
      progress += `✅ ${localCalendar.length} calendar items migrated\n\n`;
      
      // 4. Migrate watchlist
      const localWatchlist = JSON.parse(localStorage.getItem('watchlist') || '[]');
      console.log('👁️ Read from localStorage:', localWatchlist.length, 'watchlist items');
      console.log('Sample watchlist item:', localWatchlist[0]);
      progress += `👁️ Migrating ${localWatchlist.length} watchlist items...\n`;
      for (const item of localWatchlist) {
        await saveWatchlistToCloud(item);
      }
      progress += `✅ ${localWatchlist.length} watchlist items migrated\n\n`;
      
      // 5. Migrate accounts
      const localAccounts = JSON.parse(localStorage.getItem('portfolio_accounts') || '[]');
      console.log('🏦 Read from localStorage:', localAccounts.length, 'accounts');
      console.log('Sample account:', localAccounts[0]);
      progress += `🏦 Migrating ${localAccounts.length} accounts...\n`;
      for (const acc of localAccounts) {
        await saveAccountToCloud(acc);
      }
      progress += `✅ ${localAccounts.length} accounts migrated\n\n`;
      
      // 6. Migrate chat
      const localChat = JSON.parse(localStorage.getItem('portfolio_chat_messages') || '[]');
      console.log('💬 Read from localStorage:', localChat.length, 'chat messages');
      console.log('Sample chat message:', localChat[0]);
      progress += `💬 Migrating ${localChat.length} chat messages...\n`;
      for (const msg of localChat) {
        await saveChatToCloud(msg);
      }
      progress += `✅ ${localChat.length} chat messages migrated\n\n`;
      
      // Summary
      const summary = `
Migration Complete! ✅

Cloud data cleared and replaced with:

📊 Positions: ${localPositions.length}
📈 Snapshots: ${localSnapshots.length}
📅 Calendar: ${localCalendar.length}
👁️ Watchlist: ${localWatchlist.length}
🏦 Accounts: ${localAccounts.length}
💬 Chat: ${localChat.length}

Total: ${localPositions.length + localSnapshots.length + localCalendar.length + localWatchlist.length + localAccounts.length + localChat.length} items imported to cloud!

Your cloud data now matches localStorage exactly.`;
      
      console.log(progress + summary);
      alert(summary);
      
      // Reload from cloud to verify
      await loadAllDataFromCloud();
    } catch (error) {
      console.error('Migration error:', error);
      alert('❌ Error migrating data: ' + error.message + '\n\nPlease check the console for details.');
    }
  };
  
  // Load all data from cloud
  const loadAllDataFromCloud = async () => {
    if (!user) return;
    
    console.log('🔄 Loading data from cloud...');
    
    const [positions, snapshots, calendar, watchlistData, accounts, chat] = await Promise.all([
      loadPositionsFromCloud(),
      loadSnapshotsFromCloud(),
      loadCalendarFromCloud(),
      loadWatchlistFromCloud(),
      loadAccountsFromCloud(),
      loadChatFromCloud()
    ]);
    
    // Also sync API keys
    await syncApiKeys();
    
    console.log('📥 Loaded from cloud:', {
      positions: positions.length,
      snapshots: snapshots.length,
      calendar: calendar.length,
      watchlist: watchlistData.length,
      accounts: accounts.length,
      chat: chat.length
    });
    
    setPositions(positions);
    setValueSnapshots(snapshots);
    setCalendarItems(calendar);
    setWatchlist(watchlistData);
    setAccounts(accounts);
    setChatMessages(chat);
  };
  
  // DON'T auto-load on login - this was overwriting localStorage!
  // Data will load from cloud only when:
  // 1. After successful migration (user clicks "Import to Cloud")
  // 2. When user manually clicks "Load from Cloud" button
  // This prevents accidentally overwriting localStorage with empty cloud data
  
  // Analytics panel collapse state (collapsed by default)
  const [showAnalytics, setShowAnalytics] = useState(false);
  
  // Detailed positions collapse state (collapsed by default)
  const [showDetailedPositions, setShowDetailedPositions] = useState(false);
  
  // Value History collapse state (collapsed by default)
  const [showValueHistory, setShowValueHistory] = useState(false);
  
  // Precious Metals positions popup state
  const [selectedMetalType, setSelectedMetalType] = useState(null);
  
  // Asset Allocation positions popup state
  const [selectedAssetType, setSelectedAssetType] = useState(null);
  
  // IKE/IKZE asset allocation popup state
  const [selectedIkeIkzeAssetType, setSelectedIkeIkzeAssetType] = useState(null);

  // Tax view: which group is expanded on the Dashboard card
  const [expandedTaxGroup, setExpandedTaxGroup] = useState(null);
  // Tax View card on My Assets: collapsed by default
  const [taxViewOpen, setTaxViewOpen] = useState(false);
  
  // Custom tooltip ref for Top Performers/Underperformers (using ref to avoid re-renders)
  const customTooltipRef = React.useRef(null);

  // Market Board hover tooltip (ref-based so hovering doesn't re-render the app)
  const boardTooltipRef = React.useRef(null);
  React.useEffect(() => {
    const hide = () => { if (boardTooltipRef.current) boardTooltipRef.current.style.display = 'none'; };
    // Phones have no hover: a tap on a row shows the tooltip, a tap anywhere else hides it
    const hideOnOutsideTap = (e) => { if (!(e.target && e.target.closest && e.target.closest('[data-board-row]'))) hide(); };
    window.addEventListener('scroll', hide, { passive: true });
    document.addEventListener('pointerdown', hideOnOutsideTap);
    return () => {
      window.removeEventListener('scroll', hide);
      document.removeEventListener('pointerdown', hideOnOutsideTap);
    };
  }, []);
  
  // Tooltip helper functions (update DOM directly, no re-renders)
  const showTooltip = (content, x, y) => {
    if (customTooltipRef.current) {
      customTooltipRef.current.style.display = 'block';
      customTooltipRef.current.style.left = `${x}px`;
      customTooltipRef.current.style.top = `${y}px`;
      customTooltipRef.current.innerHTML = content.map((line, index) => 
        `<div style="margin-bottom: ${index < content.length - 1 ? '4px' : '0'}; font-weight: ${index === 0 ? '600' : '400'};">${line}</div>`
      ).join('');
    }
  };
  
  const hideTooltip = () => {
    if (customTooltipRef.current) {
      customTooltipRef.current.style.display = 'none';
    }
  };
  
  const updateTooltipPosition = (x, y) => {
    if (customTooltipRef.current) {
      customTooltipRef.current.style.left = `${x}px`;
      customTooltipRef.current.style.top = `${y}px`;
    }
  };
  
  // Gold and Silver futures prices state
  const [futuresPrices, setFuturesPrices] = useState({
    gold: null,
    silver: null,
    goldChange: 0,
    silverChange: 0,
    lastUpdated: null
  });
  const [loadingFutures, setLoadingFutures] = useState(false);

  // Market Board "Other" section: market instruments that aren't holdings (Yahoo Finance symbols)
  // kind 'yield': value is a yield in %, 24h change shown in basis points (bp)
  // scaleIfAbove: some yield indexes are published ×10 (42.5 = 4.25%); values above this are divided by 10
  const OTHER_INSTRUMENTS = [
    { symbol: 'DX-Y.NYB', name: 'US Dollar Index', decimals: 3, note: 'Index level (points), not a currency amount · ICE US Dollar Index' },
    { symbol: '2YY=F', name: 'US 2-Year Yield', decimals: 3, kind: 'yield', note: 'Yield in % · CBOT Micro 2-Year Yield futures' },
    { symbol: '10Y=F', name: 'US 10-Year Yield', decimals: 3, kind: 'yield', note: 'Yield in % · CBOT Micro 10-Year Yield futures' }
  ];
  const [otherQuotes, setOtherQuotes] = useState(() => {
    try { return JSON.parse(localStorage.getItem('market_other_quotes') || '{}'); } catch (e) { return {}; }
  });
  const [loadingOther, setLoadingOther] = useState(false);
  
  // Earnings calendar state
  const [earningsData, setEarningsData] = useState([]);
  const [loadingEarnings, setLoadingEarnings] = useState(false);
  const [earningsLastUpdated, setEarningsLastUpdated] = useState(null);
  const [earningsPeriod, setEarningsPeriod] = useState(60); // 30, 60, or 120 days
  
  // AI Assistant state
  const [chatOpen, setChatOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState(() => {
    const saved = localStorage.getItem('portfolio_chat_messages');
    return saved ? JSON.parse(saved) : [];
  });
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const chatMessagesEndRef = React.useRef(null);
  
  // Calendar Quick View state
  const [calendarPanelOpen, setCalendarPanelOpen] = useState(false);
  const [newsPanelOpen, setNewsPanelOpen] = useState(false);
  const [newsData, setNewsData] = useState([]);
  const [newsLoading, setNewsLoading] = useState(false);
  const [stockNewsPanelOpen, setStockNewsPanelOpen] = useState(false);
  const [stockNewsData, setStockNewsData] = useState([]);
  const [stockNewsLoading, setStockNewsLoading] = useState(false);
  const [selectedStockSymbol, setSelectedStockSymbol] = useState('');
  
  // My Accounts state
  const getInitialAccounts = () => {
    const savedAccounts = localStorage.getItem('portfolio_accounts');
    if (savedAccounts) {
      try {
        return JSON.parse(savedAccounts);
      } catch (e) {
        console.error('Error parsing accounts:', e);
        return [];
      }
    }
    return [];
  };
  
  const [accounts, setAccounts] = useState(getInitialAccounts);
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [editingAccount, setEditingAccount] = useState(null);
  const [newAccount, setNewAccount] = useState({
    name: '',
    accountNumber: '',
    link: ''
  });
  
  // Save accounts to localStorage whenever they change
  React.useEffect(() => {
    localStorage.setItem('portfolio_accounts', JSON.stringify(accounts));
  }, [accounts]);
  
  // Auto-scroll chat to bottom
  React.useEffect(() => {
    if (chatMessagesEndRef.current) {
      chatMessagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, chatLoading]);
  
  // Load value snapshots from localStorage
  const getInitialSnapshots = () => {
    const savedSnapshots = localStorage.getItem('portfolio_snapshots');
    if (savedSnapshots) {
      try {
        const parsed = JSON.parse(savedSnapshots);
        // Ensure all snapshots have IDs (add if missing)
        const withIds = parsed.map((s, index) => ({
          ...s,
          id: s.id || Date.now() + index // Add ID if missing
        }));
        // Sort by date (newest first)
        const sorted = [...withIds].sort((a, b) => new Date(b.date) - new Date(a.date));
        console.log('📂 Loaded', sorted.length, 'value snapshots from localStorage');
        return sorted;
      } catch (error) {
        console.error('❌ Error loading saved snapshots:', error);
      }
    }
    return [];
  };
  
  const [valueSnapshots, setValueSnapshots] = useState(getInitialSnapshots);
  
  // Load calendar items from localStorage
  const getInitialCalendarItems = () => {
    const savedItems = localStorage.getItem('portfolio_calendar_items');
    if (savedItems) {
      try {
        return JSON.parse(savedItems);
      } catch (e) {
        console.error('Error loading calendar items:', e);
        return [];
      }
    }
    return [];
  };
  
  const [calendarItems, setCalendarItems] = useState(getInitialCalendarItems);
  
  // Load positions from localStorage on startup, or use sample data if nothing saved
  const getInitialPositions = () => {
    const savedPositions = localStorage.getItem('portfolio_positions');
    if (savedPositions) {
      try {
        const parsed = JSON.parse(savedPositions);
        
        // Migrate old accountType to tags
        const migrated = parsed.map(pos => {
          if (pos.tags && !pos.tags) {
            pos.tags = [pos.tags];
            delete pos.tags;
          }
          if (!pos.tags) {
            pos.tags = [];
          }
          
          // Migrate Cash/Crypto positions from old USD storage to PLN
          if ((pos.type === 'Cash' || pos.type === 'Crypto') && pos.isCashPLN) {
            // Old format: totalValue in PLN, avgPrice/currentPrice converted to USD
            // New format: everything in PLN, currency='PLN'
            pos.avgPrice = pos.totalValue;
            pos.currentPrice = pos.totalValue;
            pos.currency = 'PLN';
            delete pos.isCashPLN; // Remove old flag
            console.log(`🔄 Migrated ${pos.name} from USD to PLN storage`);
          }
          
          // Ensure Cash/Crypto has currency set
          if ((pos.type === 'Cash' || pos.type === 'Crypto') && !pos.currency) {
            pos.currency = 'PLN';
          }
          
          return pos;
        });
        
        const loadedTotalValue = migrated.reduce((sum, p) => sum + (p.quantity * p.currentPrice), 0);
        console.log('📂 Loaded', migrated.length, 'positions from localStorage');
        console.log('💰 Loaded portfolio value: $' + loadedTotalValue.toFixed(2) + ' (prices from storage)');
        return migrated;
      } catch (error) {
        console.error('❌ Error loading saved positions:', error);
      }
    }
    // Return sample data only if no saved data exists
    console.log('📝 No saved data found, using sample positions');
    return [
      { id: 1, symbol: 'AAPL.US', name: 'Apple Inc.', type: 'Stocks (Global)', quantity: 50, avgPrice: 150, currentPrice: 175, currency: 'USD', tags: [] },
      { id: 2, symbol: 'BTC.CRYPTO', name: 'Bitcoin', type: 'Precious Metals', subType: 'Gold', quantity: 0.5, avgPrice: 45000, currentPrice: 52000, currency: 'USD', tags: [] },
      { id: 3, symbol: 'GLD.US', name: 'Gold ETF', type: 'Precious Metals', subType: 'Gold', quantity: 100, avgPrice: 180, currentPrice: 195, currency: 'USD', tags: [] },
      { id: 4, symbol: 'TLT.US', name: 'Treasury Bond ETF', type: 'Bond', quantity: 75, avgPrice: 140, currentPrice: 138, currency: 'USD', tags: [] },
    ];
  };
  
  const [positions, setPositions] = useState(getInitialPositions);
  
  // API Keys state
  const getInitialApiKeys = () => {
    const saved = localStorage.getItem('apiKeys');
    return saved ? JSON.parse(saved) : {
      finnhub: '',
      alphaVantage: '',
      gemini: '',
      groq: ''
    };
  };
  const [apiKeys, setApiKeys] = useState(getInitialApiKeys);
  const [showApiKeysSettings, setShowApiKeysSettings] = useState(false);
  const [apiKeysLastSynced, setApiKeysLastSynced] = useState(null);
  
  // Watchlist state
  const getInitialWatchlist = () => {
    const saved = localStorage.getItem('watchlist');
    return saved ? JSON.parse(saved) : [];
  };
  const [watchlist, setWatchlist] = useState(getInitialWatchlist);
  const [watchlistPriceData, setWatchlistPriceData] = useState({});
  const [loadingWatchlistPrices, setLoadingWatchlistPrices] = useState(false);
  const [editingWatchlistItem, setEditingWatchlistItem] = useState(null);
  const [newWatchlistItem, setNewWatchlistItem] = useState({
    symbol: '',
    name: '',
    type: 'Stocks (Global)',
    subType: '',
    tags: []
  });
  
  // Ratios state for Cockpit
  const [ratiosData, setRatiosData] = useState({
    goldPrice: null,
    silverPrice: null,
    dowPrice: null,
    goldSilverRatio: null,
    dowGoldRatio: null,
    lastUpdated: null
  });
  const [loadingRatios, setLoadingRatios] = useState(false);

  // Sorting state for positions table
  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' });

  const [showAddPosition, setShowAddPosition] = useState(false);
  const [editingPosition, setEditingPosition] = useState(null);
  const [showEditPosition, setShowEditPosition] = useState(false);
  const [showAddSnapshot, setShowAddSnapshot] = useState(false);
  const [editingSnapshot, setEditingSnapshot] = useState(null);
  const [newSnapshot, setNewSnapshot] = useState({ date: '', value: '' });
  const [showCalendarForm, setShowCalendarForm] = useState(false);
  const [editingCalendarItem, setEditingCalendarItem] = useState(null);
  const [newCalendarItem, setNewCalendarItem] = useState({
    type: 'Event',
    date: '',
    title: '',
    symbol: '',
    remarks: ''
  });
  const [calendarView, setCalendarView] = useState('list'); // 'list' or 'grid'
  const [currentViewMonth, setCurrentViewMonth] = useState(new Date()); // For grid view navigation
  const [newPosition, setNewPosition] = useState({
    symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: [], quantity: '', avgPrice: '', currentPrice: '', totalValue: '', currency: ''
  });
  // Currency of the position being added/edited: chosen, or suggested from symbol and type
  const formCurrency = newPosition.currency || guessCurrency(newPosition.symbol, newPosition.type);
  const renderCurrencySelect = (ring) => (
    <div>
      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Currency</label>
      <select
        value={formCurrency}
        onChange={(e) => setNewPosition({ ...newPosition, currency: e.target.value })}
        className={`w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 ${ring} focus:border-transparent`}
      >
        {[...new Set([...SUPPORTED_CURRENCIES, formCurrency])].map(c => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
        {newPosition.currency
          ? 'Enter the prices below in this currency.'
          : `Suggested from the ${newPosition.symbol && (isCryptoFund(newPosition) || !['Stocks (PL)', 'Stocks (Poland)', 'Cash', 'Crypto'].includes(newPosition.type)) ? 'symbol' : 'type'}. Enter the prices below in this currency.`}
      </p>
    </div>
  );

  // Generate comprehensive mock data for demo mode
  const generateMockData = () => {
    const mockPositions = [
      { id: '1', symbol: 'AAPL', name: 'Apple Inc.', type: 'Stocks (Global)', subType: '', quantity: 50, avgPrice: 150.25, currentPrice: 184.50, currency: 'USD', tags: ['Tech', 'Growth'] },
      { id: '2', symbol: 'MSFT', name: 'Microsoft Corp', type: 'Stocks (Global)', subType: '', quantity: 75, avgPrice: 280.00, currentPrice: 378.85, currency: 'USD', tags: ['Tech', 'Dividend'] },
      { id: '3', symbol: 'GOOGL', name: 'Alphabet Inc.', type: 'Stocks (Global)', subType: '', quantity: 30, avgPrice: 120.00, currentPrice: 141.80, currency: 'USD', tags: ['Tech'] },
      { id: '4', symbol: 'PKO.PL', name: 'PKO Bank Polski', type: 'Stocks (Poland)', subType: '', quantity: 200, avgPrice: 38.50, currentPrice: 45.20, currency: 'PLN', tags: ['Banking', 'Dividend'] },
      { id: '5', symbol: 'CDR.PL', name: 'CD Projekt', type: 'Stocks (Poland)', subType: '', quantity: 150, avgPrice: 85.00, currentPrice: 112.30, currency: 'PLN', tags: ['Gaming', 'Growth'] },
      { id: '6', symbol: 'JNJ', name: 'Johnson & Johnson', type: 'Stocks (Global)', subType: '', quantity: 40, avgPrice: 155.00, currentPrice: 162.45, currency: 'USD', tags: ['Healthcare', 'Dividend'] },
      { id: '7', symbol: 'PAXG', name: 'PAX Gold', type: 'Precious Metals', subType: 'Gold', quantity: 4.2, avgPrice: 2100.00, currentPrice: 2487.50, currency: 'USD', tags: ['Gold', 'Digital'] },
      { id: '8', symbol: 'GOLD-SPOT', name: 'Physical Gold Coins', type: 'Precious Metals', subType: 'Gold', quantity: 2.5, avgPrice: 2050.00, currentPrice: 2487.50, currency: 'USD', tags: ['Gold', 'Physical', 'SPOT'] },
      { id: '9', symbol: 'SILVER-SPOT', name: 'Silver Bars', type: 'Precious Metals', subType: 'Silver', quantity: 150, avgPrice: 24.50, currentPrice: 29.25, currency: 'USD', tags: ['Silver', 'Physical', 'SPOT'] },
      { id: '10', symbol: 'BTC.CRYPTO', name: 'Bitcoin', type: 'Crypto', subType: '', quantity: 0.5, avgPrice: 42000.00, currentPrice: 67850.00, currency: 'USD', tags: ['Crypto', 'BTC'] },
      { id: '11', symbol: 'ETH.CRYPTO', name: 'Ethereum', type: 'Crypto', subType: '', quantity: 3.2, avgPrice: 2400.00, currentPrice: 3650.00, currency: 'USD', tags: ['Crypto', 'ETH'] },
      { id: '12', symbol: 'CASH', name: 'Cash in PLN', type: 'Cash', subType: '', quantity: 15000, avgPrice: 1.00, currentPrice: 1.00, currency: 'PLN', tags: ['Cash'] },
      { id: '13', symbol: 'CASH_USD', name: 'Cash in USD', type: 'Cash', subType: '', quantity: 5000, avgPrice: 1.00, currentPrice: 1.00, currency: 'USD', tags: ['Cash'] },
      { id: '14', symbol: 'TLT', name: 'iShares 20+ Year Treasury Bond', type: 'Bonds', subType: '', quantity: 100, avgPrice: 95.00, currentPrice: 92.75, currency: 'USD', tags: ['Bonds', 'Gov'] }
    ];

    const mockSnapshots = [
      { id: '1', date: '2022-01-15', value: 65000 },
      { id: '2', date: '2022-03-20', value: 68000 },
      { id: '3', date: '2022-06-10', value: 72000 },
      { id: '4', date: '2022-09-05', value: 75000 },
      { id: '5', date: '2022-12-28', value: 80000 },
      { id: '6', date: '2023-01-15', value: 85000 },
      { id: '7', date: '2023-03-20', value: 92000 },
      { id: '8', date: '2023-06-10', value: 98000 },
      { id: '9', date: '2023-09-05', value: 105000 },
      { id: '10', date: '2023-12-28', value: 118000 },
      { id: '11', date: '2024-03-15', value: 125000 },
      { id: '12', date: '2024-06-20', value: 138000 },
      { id: '13', date: '2024-09-10', value: 145000 },
      { id: '14', date: '2024-12-15', value: 156000 },
      { id: '15', date: '2025-02-01', value: 167000 }
    ];

    const mockWatchlist = [
      { id: '1', symbol: 'NVDA', name: 'NVIDIA Corp', type: 'Stocks (Global)', subType: '', tags: ['Tech', 'AI'] },
      { id: '2', symbol: 'TSLA', name: 'Tesla Inc.', type: 'Stocks (Global)', subType: '', tags: ['EV', 'Growth'] },
      { id: '3', symbol: 'META', name: 'Meta Platforms', type: 'Stocks (Global)', subType: '', tags: ['Tech', 'Social'] },
      { id: '4', symbol: 'AMD', name: 'Advanced Micro Devices', type: 'Stocks (Global)', subType: '', tags: ['Tech', 'Chips'] },
      { id: '5', symbol: 'PLTR', name: 'Palantir Technologies', type: 'Stocks (Global)', subType: '', tags: ['Tech', 'AI'] }
    ];

    const mockAccounts = [
      { id: '1', name: 'Interactive Brokers', accountNumber: 'U1234567', link: 'https://interactivebrokers.com' },
      { id: '2', name: 'mBank', accountNumber: '12 1140 2004 0000 3502 7924 0345', link: 'https://mbank.pl' },
      { id: '3', name: 'XTB', accountNumber: 'XTB-9876543', link: 'https://xtb.com' }
    ];

    const mockPriceData = {
      'AAPL': { price: 184.50, change24h: 2.15 },
      'MSFT': { price: 378.85, change24h: 1.87 },
      'GOOGL': { price: 141.80, change24h: -0.45 },
      'PKO.PL': { price: 45.20, change24h: 0.89 },
      'CDR.PL': { price: 112.30, change24h: 3.25 },
      'JNJ': { price: 162.45, change24h: 0.32 },
      'PAXG': { price: 2487.50, change24h: 0.78 },
      'GOLD-SPOT': { price: 2487.50, change24h: 0.78 },
      'SILVER-SPOT': { price: 29.25, change24h: 1.12 },
      'BTC.CRYPTO': { price: 67850.00, change24h: 4.55 },
      'ETH.CRYPTO': { price: 3650.00, change24h: 3.21 },
      'TLT': { price: 92.75, change24h: -0.15 },
      'CASH': { price: 1.00, change24h: 0 },
      'CASH_USD': { price: 1.00, change24h: 0 }
    };

    const mockWatchlistPriceData = {
      'NVDA': { currentPrice: 892.50, change24h: 5.67 },
      'TSLA': { currentPrice: 178.35, change24h: -2.34 },
      'META': { currentPrice: 485.20, change24h: 1.89 },
      'AMD': { currentPrice: 178.90, change24h: 4.12 },
      'PLTR': { currentPrice: 67.45, change24h: 6.78 }
    };

    const mockDividendData = {
      'AAPL': {
        annualDividend: 0.96,
        dividendYield: 0.52,
        nextDividend: {
          exDividendDate: '2025-05-10',
          amount: 0.24,
          estimated: false
        }
      },
      'MSFT': {
        annualDividend: 3.00,
        dividendYield: 0.79,
        nextDividend: {
          exDividendDate: '2025-05-15',
          amount: 0.75,
          estimated: false
        }
      },
      'JNJ': {
        annualDividend: 4.76,
        dividendYield: 2.93,
        nextDividend: {
          exDividendDate: '2025-05-22',
          amount: 1.19,
          estimated: false
        }
      },
      'PKO.PL': {
        annualDividend: 5.00,
        dividendYield: 11.06,
        nextDividend: {
          exDividendDate: '2025-06-01',
          amount: 2.50,
          estimated: true
        }
      }
    };

    const mockRatiosData = {
      goldPrice: 2487.50,
      silverPrice: 29.25,
      dowPrice: 40892.20,
      goldSilverRatio: 85.04,
      dowGoldRatio: 16.44,
      lastUpdated: new Date().toISOString()
    };

    return {
      positions: mockPositions,
      snapshots: mockSnapshots,
      watchlist: mockWatchlist,
      accounts: mockAccounts,
      priceData: mockPriceData,
      watchlistPriceData: mockWatchlistPriceData,
      dividendData: mockDividendData,
      ratiosData: mockRatiosData
    };
  };

  // Helper function to sort snapshots by date (newest first)
  const sortSnapshotsByDate = (snapshots) => {
    return [...snapshots].sort((a, b) => new Date(b.date) - new Date(a.date));
  };

  // Use either real or mock data based on demoMode
  const mockData = React.useMemo(() => demoMode ? generateMockData() : null, [demoMode]);
  const displayPositions = demoMode && mockData ? mockData.positions : positions;
  const displaySnapshots = React.useMemo(() => {
    const snapshots = demoMode && mockData ? mockData.snapshots : valueSnapshots;
    return sortSnapshotsByDate(snapshots);
  }, [demoMode, mockData, valueSnapshots]);
  const displayWatchlist = demoMode && mockData ? mockData.watchlist : watchlist;
  const displayAccounts = demoMode && mockData ? mockData.accounts : accounts;
  const displayPriceData = demoMode && mockData ? mockData.priceData : priceData;
  const displayWatchlistPriceData = demoMode && mockData ? mockData.watchlistPriceData : watchlistPriceData;
  const displayDividendData = demoMode && mockData ? mockData.dividendData : dividendData;
  const displayRatiosData = demoMode && mockData ? mockData.ratiosData : ratiosData;

  const calculateMetrics = () => {
    let totalValue = 0;
    let totalCost = 0;
    let totalValue24hAgo = 0;
    
    displayPositions.forEach(pos => {
      // Get 24h price change
      const priceInfo = displayPriceData[pos.symbol];
      const change24h = priceInfo?.change24h || 0;
      
      // Calculate price 24h ago
      const currentPrice = pos.currentPrice;
      const price24hAgo = change24h !== 0 ? currentPrice / (1 + change24h / 100) : currentPrice;
      
      // Convert from the position's own currency to PLN
      totalValue += toPLN(pos.quantity * currentPrice, pos);
      totalCost += toPLN(pos.quantity * pos.avgPrice, pos);
      totalValue24hAgo += toPLN(pos.quantity * price24hAgo, pos);
    });
    
    const totalGainLoss = totalValue - totalCost;
    const totalGainLossPercent = totalCost > 0 ? ((totalValue - totalCost) / totalCost) * 100 : 0;
    
    // Calculate 24h change
    const change24h = totalValue - totalValue24hAgo;
    const change24hPercent = totalValue24hAgo > 0 ? ((totalValue - totalValue24hAgo) / totalValue24hAgo) * 100 : 0;
    
    return { 
      totalValue, 
      totalCost, 
      totalGainLoss, 
      totalGainLossPercent,
      change24h,
      change24hPercent
    };
  };

  // Recalculate metrics whenever positions, demo mode, price data, or exchange rate changes
  const metrics = useMemo(() => calculateMetrics(), [positions, demoMode, fxRates, displayPriceData]);

  // Save positions to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem('portfolio_positions', JSON.stringify(positions));
    const totalValue = displayPositions.reduce((sum, p) => sum + (p.quantity * p.currentPrice), 0);
    console.log('💾 Saved', positions.length, 'positions to localStorage (Total: $' + totalValue.toFixed(2) + ')');
  }, [positions]);
  
  // Save watchlist to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem('watchlist', JSON.stringify(watchlist));
    console.log('💾 Saved', watchlist.length, 'watchlist items to localStorage');
  }, [watchlist]);

  // Save snapshots to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem('portfolio_snapshots', JSON.stringify(valueSnapshots));
    console.log('💾 Saved', valueSnapshots.length, 'snapshots to localStorage');
  }, [valueSnapshots]);

  // Save calendar items to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem('portfolio_calendar_items', JSON.stringify(calendarItems));
    console.log('💾 Saved', calendarItems.length, 'calendar items to localStorage');
  }, [calendarItems]);

  // Clean up outdated calendar items (dates older than today)
  const cleanupOutdatedCalendarItems = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const outdatedItems = calendarItems.filter(item => {
      const itemDate = new Date(item.date);
      itemDate.setHours(0, 0, 0, 0);
      return itemDate < today;
    });
    
    if (outdatedItems.length > 0) {
      console.log('🗑️ Cleaning up', outdatedItems.length, 'outdated calendar items');
      outdatedItems.forEach(item => {
        console.log(`   - Removing: ${item.title} (${item.date})`);
      });
      
      const updatedItems = calendarItems.filter(item => {
        const itemDate = new Date(item.date);
        itemDate.setHours(0, 0, 0, 0);
        return itemDate >= today;
      });
      
      setCalendarItems(updatedItems);
      console.log('✅ Cleanup complete:', updatedItems.length, 'items remaining');
    } else {
      console.log('✅ No outdated calendar items to clean up');
    }
  };

  useEffect(() => {
    console.log('🚀 Portfolio Manager loaded');
    console.log('📊 Initial positions count:', positions.length);
    
    // Clean up outdated calendar items
    cleanupOutdatedCalendarItems();
    
    console.log('💵 Starting price fetch...');
    fetchExchangeRate();
    fetchAllPrices();
  }, []);

  // Fetch exchange rates for all currencies (as PLN per unit)
  const fetchExchangeRate = async () => {
    try {
      console.log('🔄 Fetching exchange rates...');
      const response = await fetch('https://api.exchangerate-api.com/v4/latest/USD');
      
      if (response.ok) {
        const data = await response.json();
        if (data.rates && data.rates.PLN) {
          // API rates are "units per 1 USD"; 1 unit of X = PLN rate / X rate
          const rates = {};
          Object.entries(data.rates).forEach(([code, perUsd]) => {
            if (perUsd > 0) rates[code] = data.rates.PLN / perUsd;
          });
          rates.PLN = 1;
          const updatedAt = new Date().toISOString();
          setFxRates(rates);
          setFxUpdatedAt(updatedAt);
          try { localStorage.setItem('fx_rates', JSON.stringify({ rates, updatedAt })); } catch (e) {}
          console.log('✅ Exchange rates updated: 1 USD =', rates.USD.toFixed(4), 'PLN, 1 EUR =', (rates.EUR || 0).toFixed(4), 'PLN');
        }
      }
    } catch (error) {
      console.error('❌ Error fetching exchange rates:', error);
      console.log('💡 Using last known exchange rates');
    }
  };

  // Fetch general market news from Finnhub
  const fetchGeneralNews = async () => {
    setNewsLoading(true);
    try {
      console.log('📰 Fetching general market news...');
      
      if (!apiKeys.finnhub) {
        console.warn('⚠️ Finnhub API key not configured');
        setNewsData([]);
        setNewsLoading(false);
        return;
      }
      
      const apiKey = apiKeys.finnhub;
      const url = `https://finnhub.io/api/v1/news?category=general&token=${apiKey}`;
      
      const response = await fetch(url);
      
      if (!response.ok) {
        console.error('❌ Failed to fetch news: HTTP', response.status);
        setNewsData([]);
        setNewsLoading(false);
        return;
      }
      
      const data = await response.json();
      
      // Take top 10 news items
      const newsItems = (data || []).slice(0, 10).map(article => ({
        id: article.id,
        headline: article.headline,
        summary: article.summary || '',
        source: article.source,
        url: article.url,
        image: article.image,
        datetime: new Date(article.datetime * 1000).toISOString(),
        category: article.category,
        related: article.related || ''
      }));
      
      setNewsData(newsItems);
      console.log('✅ Fetched', newsItems.length, 'news articles');
      
    } catch (error) {
      console.error('❌ Error fetching news:', error);
      setNewsData([]);
    } finally {
      setNewsLoading(false);
    }
  };

  // Fetch company-specific news from Finnhub (last 7 days)
  const fetchStockNews = async (symbol) => {
    setStockNewsLoading(true);
    try {
      // Strip exchange suffix (e.g., AMD.US → AMD)
      const cleanSymbol = stripExchangeSuffix(symbol);
      
      console.log(`📰 Fetching news for ${cleanSymbol}...`);
      
      // Calculate date range (last 7 days)
      const toDate = new Date();
      const fromDate = new Date();
      fromDate.setDate(fromDate.getDate() - 7);
      
      const fromDateStr = fromDate.toISOString().split('T')[0];
      const toDateStr = toDate.toISOString().split('T')[0];
      
      if (!apiKeys.finnhub) {
        console.warn('⚠️ Finnhub API key not configured');
        setStockNews([]);
        setLoadingStockNews(false);
        return;
      }
      
      const apiKey = apiKeys.finnhub;
      const url = `https://finnhub.io/api/v1/company-news?symbol=${cleanSymbol}&from=${fromDateStr}&to=${toDateStr}&token=${apiKey}`;
      
      const response = await fetch(url);
      
      if (!response.ok) {
        console.error('❌ Failed to fetch stock news: HTTP', response.status);
        setStockNewsData([]);
        setStockNewsLoading(false);
        return;
      }
      
      const data = await response.json();
      
      // Take top 20 news items
      const newsItems = (data || []).slice(0, 20).map(article => ({
        id: article.id,
        headline: article.headline,
        summary: article.summary || '',
        source: article.source,
        url: article.url,
        image: article.image,
        datetime: new Date(article.datetime * 1000).toISOString(),
        category: article.category,
        related: article.related || ''
      }));
      
      setStockNewsData(newsItems);
      console.log('✅ Fetched', newsItems.length, 'news articles for', cleanSymbol);
      
    } catch (error) {
      console.error('❌ Error fetching stock news:', error);
      setStockNewsData([]);
    } finally {
      setStockNewsLoading(false);
    }
  };

  const fetchDividends = async () => {
    if (displayPositions.length === 0) {
      console.log('No positions to fetch dividends for');
      return;
    }
    
    // Filter positions that might have dividends
    // Skip Polish stocks (.PL) as we don't have good API for them
    const stockPositions = displayPositions.filter(p => {
      const symbol = p.symbol || '';
      const isPolishStock = symbol.includes('.PL');
      const isStockType = p.type === 'Stocks (Global)' || p.type === 'Precious Metals';
      return !isPolishStock && isStockType && symbol.trim() !== '';
    });
    
    if (stockPositions.length === 0) {
      console.log('No stock positions to fetch dividends for (Polish stocks excluded)');
      return;
    }
    
    console.log('🔄 Starting to fetch dividends for', stockPositions.length, 'stock positions');
    setLoadingDividends(true);

    if (!apiKeys.alphaVantage) {
      console.warn('⚠️ Alpha Vantage API key not configured');
      setLoadingDividends(false);
      return;
    }

    const newDividendData = {};
    const ALPHA_VANTAGE_KEY = apiKeys.alphaVantage;

    // Alpha Vantage has rate limits (25 requests/day for free tier, 75/min for premium)
    // We'll add a small delay between requests
    const fetchWithDelay = async (pos, index) => {
      // Add delay between requests (250ms = 4 requests/second)
      if (index > 0) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      
      try {
        // Convert symbol: Remove .US suffix, keep base symbol
        // Examples: NVO.US -> NVO, AAPL -> AAPL
        const baseSymbol = pos.symbol.split('.')[0];
        console.log(`📊 Fetching dividend for ${pos.symbol} (API symbol: ${baseSymbol})`);

        // Alpha Vantage API call
        const apiUrl = `https://www.alphavantage.co/query?function=DIVIDENDS&symbol=${baseSymbol}&apikey=${ALPHA_VANTAGE_KEY}`;
        
        const response = await fetch(apiUrl);
        
        if (response.ok) {
          const data = await response.json();
          console.log(`📊 Alpha Vantage dividend data for ${pos.symbol}:`, data);
          
          // Check for API errors
          if (data['Error Message']) {
            console.warn(`⚠️ API error for ${pos.symbol}:`, data['Error Message']);
            return;
          }
          
          if (data['Note']) {
            console.warn(`⚠️ API rate limit reached:`, data['Note']);
            return;
          }
          
          if (data.data && Array.isArray(data.data) && data.data.length > 0) {
            // Alpha Vantage returns data in format:
            // { data: [ { ex_dividend_date: "2024-02-08", amount: "0.25" }, ... ] }
            const dividends = data.data;
            
            // Convert to our format and sort by date (most recent first)
            const dividendArray = dividends.map(div => ({
              date: div.ex_dividend_date,
              amount: parseFloat(div.amount),
              timestamp: new Date(div.ex_dividend_date).getTime() / 1000
            })).sort((a, b) => b.timestamp - a.timestamp);
            
            console.log(`✨ Processed ${dividendArray.length} dividends for ${pos.symbol}`);
            
            if (dividendArray.length > 0) {
              // Get recent dividends for annual calculation
              // Most US stocks pay quarterly (4 times/year)
              const recentDividends = dividendArray.slice(0, 4);
              const annualDividend = recentDividends.reduce((sum, d) => sum + d.amount, 0);
              const dividendYield = pos.currentPrice > 0 ? (annualDividend / pos.currentPrice * 100) : 0;
              
              // Find next upcoming dividend
              const today = new Date();
              today.setHours(0, 0, 0, 0);
              
              // Look for future ex-dividend dates
              const upcomingDividends = dividendArray.filter(div => {
                const divDate = new Date(div.date);
                divDate.setHours(0, 0, 0, 0);
                return divDate >= today;
              });
              
              let nextDividend = null;
              if (upcomingDividends.length > 0) {
                // We have actual upcoming dividend data
                const next = upcomingDividends[upcomingDividends.length - 1]; // Get the nearest future date
                nextDividend = {
                  exDividendDate: next.date,
                  amount: next.amount,
                  estimated: false
                };
              } else if (dividendArray.length >= 2) {
                // Estimate next dividend based on historical pattern
                const lastDiv = dividendArray[0];
                const prevDiv = dividendArray[1];
                const daysBetween = (lastDiv.timestamp - prevDiv.timestamp) / (24 * 60 * 60);
                
                // Estimate next date
                const nextTimestamp = lastDiv.timestamp + (daysBetween * 24 * 60 * 60);
                const nextDate = new Date(nextTimestamp * 1000);
                
                // Only show if in the future
                if (nextDate > today) {
                  nextDividend = {
                    exDividendDate: nextDate.toISOString().split('T')[0],
                    amount: lastDiv.amount, // Estimate same as last
                    estimated: true
                  };
                }
              }
              
              newDividendData[pos.symbol] = {
                allDividends: dividendArray,
                nextDividend: nextDividend,
                annualDividend: annualDividend,
                dividendYield: dividendYield,
                frequency: recentDividends.length,
                lastDividend: dividendArray[0]
              };
              
              console.log(`✨ Dividend summary for ${pos.symbol}:`, {
                annual: annualDividend.toFixed(4),
                yield: dividendYield.toFixed(2) + '%',
                next: nextDividend?.exDividendDate || 'N/A',
                estimated: nextDividend?.estimated || false
              });
            } else {
              console.log(`ℹ️ No dividend history for ${pos.symbol}`);
            }
          } else {
            console.log(`ℹ️ No dividend data available for ${pos.symbol}`);
          }
        } else {
          console.warn(`⚠️ Failed to fetch dividend for ${pos.symbol}, status:`, response.status);
        }
      } catch (error) {
        console.error(`❌ Error fetching dividend for ${pos.symbol}:`, error);
      }
    };

    // Fetch sequentially with delays to respect rate limits
    for (let i = 0; i < stockPositions.length; i++) {
      await fetchWithDelay(stockPositions[i], i);
    }
    
    // Set all dividend data at once
    setDividendData(prev => ({
      ...prev,
      ...newDividendData
    }));
    
    setLoadingDividends(false);
    console.log('✅ All dividend data fetched');
    
    // Sync dividends to calendar with the new data
    syncDividendsToCalendar(newDividendData);
  };

  // Fetch detailed dividend history for a specific symbol
  const fetchDividendHistory = async (symbol, positionData) => {
    setLoadingDividendHistory(true);
    setSelectedDividendSymbol(symbol);
    setDividendHistoryOpen(true);
    
    try {
      // Convert symbol: Remove exchange suffix
      const baseSymbol = symbol.split('.')[0];
      console.log(`📊 Fetching detailed dividend history for ${symbol} (API: ${baseSymbol})`);

      if (!apiKeys.alphaVantage) {
        setDividendHistoryData({
          error: 'Alpha Vantage API key not configured. Please add it in Settings.',
          symbol: symbol,
          positionData: positionData
        });
        setLoadingDividendHistory(false);
        return;
      }

      const ALPHA_VANTAGE_KEY = apiKeys.alphaVantage;
      const apiUrl = `https://www.alphavantage.co/query?function=DIVIDENDS&symbol=${baseSymbol}&apikey=${ALPHA_VANTAGE_KEY}`;
      
      const response = await fetch(apiUrl);
      
      if (response.ok) {
        const data = await response.json();
        
        // Check for API errors
        if (data['Error Message']) {
          console.warn(`⚠️ API error:`, data['Error Message']);
          setDividendHistoryData({
            error: 'Unable to fetch dividend data for this symbol',
            symbol: symbol,
            positionData: positionData
          });
          setLoadingDividendHistory(false);
          return;
        }
        
        if (data['Note']) {
          console.warn(`⚠️ API rate limit:`, data['Note']);
          setDividendHistoryData({
            error: 'API rate limit reached. Please try again later.',
            symbol: symbol,
            positionData: positionData
          });
          setLoadingDividendHistory(false);
          return;
        }
        
        if (data.data && Array.isArray(data.data)) {
          const dividends = data.data;
          
          // Sort by date (most recent first)
          const sortedDividends = dividends.map(div => ({
            date: div.ex_dividend_date,
            amount: parseFloat(div.amount),
            timestamp: new Date(div.ex_dividend_date).getTime()
          })).sort((a, b) => b.timestamp - a.timestamp);
          
          // Separate past and future dividends
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          
          const pastDividends = sortedDividends.filter(div => {
            const divDate = new Date(div.date);
            divDate.setHours(0, 0, 0, 0);
            return divDate < today;
          });
          
          const futureDividends = sortedDividends.filter(div => {
            const divDate = new Date(div.date);
            divDate.setHours(0, 0, 0, 0);
            return divDate >= today;
          });
          
          // Calculate forecasted dividends if none in future
          let forecastedDividends = [];
          if (futureDividends.length === 0 && pastDividends.length >= 2) {
            // Estimate based on pattern
            const lastDiv = pastDividends[0];
            const prevDiv = pastDividends[1];
            const daysBetween = (lastDiv.timestamp - prevDiv.timestamp) / (1000 * 60 * 60 * 24);
            
            // Forecast next 4 dividends
            for (let i = 1; i <= 4; i++) {
              const nextTimestamp = lastDiv.timestamp + (daysBetween * i * 24 * 60 * 60 * 1000);
              const nextDate = new Date(nextTimestamp);
              
              if (nextDate > today) {
                forecastedDividends.push({
                  date: nextDate.toISOString().split('T')[0],
                  amount: lastDiv.amount,
                  timestamp: nextTimestamp,
                  estimated: true
                });
              }
            }
          }
          
          // Calculate statistics
          const last12Months = pastDividends.slice(0, 4);
          const annualDividend = last12Months.reduce((sum, d) => sum + d.amount, 0);
          const avgDividend = pastDividends.length > 0 
            ? pastDividends.reduce((sum, d) => sum + d.amount, 0) / pastDividends.length 
            : 0;
          
          setDividendHistoryData({
            symbol: symbol,
            positionData: positionData,
            pastDividends: pastDividends,
            futureDividends: futureDividends,
            forecastedDividends: forecastedDividends,
            statistics: {
              total: sortedDividends.length,
              annualDividend: annualDividend,
              avgDividend: avgDividend,
              frequency: last12Months.length
            }
          });
          
          console.log(`✨ Loaded ${sortedDividends.length} dividend records for ${symbol}`);
        } else {
          setDividendHistoryData({
            error: 'No dividend data available for this symbol',
            symbol: symbol,
            positionData: positionData
          });
        }
      } else {
        setDividendHistoryData({
          error: 'Failed to fetch dividend data',
          symbol: symbol,
          positionData: positionData
        });
      }
    } catch (error) {
      console.error(`❌ Error fetching dividend history:`, error);
      setDividendHistoryData({
        error: 'An error occurred while fetching dividend data',
        symbol: symbol,
        positionData: positionData
      });
    }
    
    setLoadingDividendHistory(false);
  };

  const generateReport = async () => {
    if (displayPositions.length === 0) {
      alert('No positions in portfolio to generate report');
      return;
    }
    
    setGeneratingReport(true);
    setReportContent('');
    
    try {
      // Format portfolio data for the prompt
      const portfolioData = displayPositions.map(pos => {
        const totalValue = pos.quantity * pos.currentPrice;
        const totalValuePLN = toPLN(totalValue, pos);
        const priceInfo = displayPriceData[pos.symbol];
        const change24h = priceInfo?.change24h || 0;
        
        return {
          symbol: pos.symbol,
          name: pos.name,
          type: pos.type,
          quantity: pos.quantity,
          currentPrice: pos.currentPrice,
          currency: getCurrency(pos),
          totalValue: totalValue,
          totalValuePLN: totalValuePLN,
          change24h: change24h,
          tags: pos.tags || []
        };
      });
      
      // Calculate total portfolio value
      const totalPortfolioValuePLN = portfolioData.reduce((sum, p) => sum + p.totalValuePLN, 0);
      const currenciesUsed = [...new Set(portfolioData.map(p => p.currency))].filter(c => c !== 'PLN');
      
      // Get current date for report
      const today = new Date().toISOString().split('T')[0];
      
      // Format portfolio summary
      const portfolioSummary = `
PORTFOLIO OVERVIEW (as of ${today}):
- Total Value: ${totalPortfolioValuePLN.toFixed(2)} PLN
- Number of Positions: ${positions.length}
- Exchange Rates: ${currenciesUsed.length ? currenciesUsed.map(c => `1 ${c} = ${(fxRate(c) || 0).toFixed(4)} PLN`).join(', ') : 'all positions in PLN'}

POSITIONS:
${portfolioData.map(p => `
- ${p.symbol} (${p.name})
  Type: ${p.type}
  Quantity: ${p.quantity}
  Current Price: ${withCurrency(p.currentPrice.toFixed(2), p.currency)}
  Total Value: ${withCurrency(p.totalValue.toFixed(2), p.currency)} (${p.totalValuePLN.toFixed(2)} PLN)
  24h Change: ${p.change24h >= 0 ? '+' : ''}${p.change24h.toFixed(2)}%
  Tags: ${p.tags.length > 0 ? p.tags.join(', ') : 'None'}
`).join('\n')}
      `.trim();
      
      const reportPrompt = 'You are an investment analyst. Generate a comprehensive daily investment report for the user.\n\n' +
        'USER PORTFOLIO\n' +
        portfolioSummary + '\n\n' +
        'INSTRUCTIONS\n' +
        'Generate a structured report with:\n\n' +
        '1. Portfolio Summary\n' +
        '- Overall performance assessment based on 24h changes shown\n' +
        '- Biggest contributors and detractors\n' +
        '- Notable movements or risks\n\n' +
        '2. Asset-by-Asset Commentary\n' +
        'For each major asset in the portfolio:\n' +
        '- Interpret the 24h price movement\n' +
        '- Discuss general market context and trends\n' +
        '- Provide insights on what this means for the investor\n\n' +
        '3. Portfolio Analysis\n' +
        '- Diversification assessment\n' +
        '- Risk concentration (single assets over 20%)\n' +
        '- Asset allocation review\n' +
        '- Currency exposure (USD/PLN)\n\n' +
        '4. Risk Assessment\n' +
        '- Key risks affecting the holdings\n' +
        '- Market volatility considerations\n' +
        '- Sector-specific risks\n\n' +
        '5. Recommendations\n' +
        '- Rebalancing suggestions\n' +
        '- Diversification opportunities\n' +
        '- Strategic considerations\n\n' +
        '6. Market Context\n' +
        '- General market trends\n' +
        '- Sector performance patterns\n' +
        '- Economic cycle considerations\n\n' +
        'STYLE\n' +
        '- Be factual and analytical\n' +
        '- Use clear headings and structure\n' +
        '- Provide actionable insights\n' +
        '- Keep tone professional\n\n' +
        'Generate the report now.';

      console.log('📊 Generating report with Groq AI...');
      
      if (!apiKeys.groq) {
        setReportContent('⚠️ Groq API key not configured. Please add your API key in Settings to use AI report generation.');
        setGeneratingReport(false);
        return;
      }
      
      // Use Groq API key from settings
      const apiKey = apiKeys.groq;
      
      // Call Groq API
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [
            {
              role: 'system',
              content: 'You are a professional investment analyst. Provide detailed, analytical investment reports with clear structure and actionable insights.'
            },
            {
              role: 'user',
              content: reportPrompt
            }
          ],
          temperature: 0.3,
          max_tokens: 4096
        })
      });
      
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('API authentication error. Please check the API key.');
        }
        const errorData = await response.json().catch(() => ({}));
        throw new Error(`API error: ${response.status} - ${errorData.error?.message || 'Unknown error'}`);
      }
      
      const data = await response.json();
      console.log('✅ Report generated:', data);
      
      // Extract text content from response
      const reportText = data.choices?.[0]?.message?.content || '';
      
      if (reportText) {
        setReportContent(reportText);
        console.log('📊 Report ready to display');
      } else {
        throw new Error('No content in response');
      }
      
    } catch (error) {
      console.error('❌ Error generating report:', error);
      alert(`Failed to generate report: ${error.message}\n\nMake sure you have a valid Perplexity API key from https://www.perplexity.ai/settings/api`);
    } finally {
      setGeneratingReport(false);
    }
  };

  const generatePreciousMetalsReport = async () => {
    setGeneratingPMReport(true);
    setPMReportContent('');
    
    try {
      console.log('📊 Fetching precious metals market data...');
      
      const corsProxy = CORS_PROXY;
      
      // 1. Fetch Gold price (GC=F)
      console.log('🥇 Fetching Gold price...');
      const goldUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1m';
      const goldResponse = await fetch(corsProxy + encodeURIComponent(goldUrl));
      const goldData = await goldResponse.json();
      const goldPrice = goldData.chart?.result?.[0]?.meta?.regularMarketPrice;
      
      if (!goldPrice) {
        throw new Error('Failed to fetch Gold price');
      }
      console.log('✅ Gold price:', goldPrice);
      
      // 2. Fetch Silver price (SI=F)
      console.log('🥈 Fetching Silver price...');
      const silverUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/SI=F?interval=1m';
      const silverResponse = await fetch(corsProxy + encodeURIComponent(silverUrl));
      const silverData = await silverResponse.json();
      const silverPrice = silverData.chart?.result?.[0]?.meta?.regularMarketPrice;
      
      if (!silverPrice) {
        throw new Error('Failed to fetch Silver price');
      }
      console.log('✅ Silver price:', silverPrice);
      
      // 3. Fetch Dow Jones index (^DJI)
      console.log('📈 Fetching Dow Jones index...');
      const dowUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/^DJI?interval=1m';
      const dowResponse = await fetch(corsProxy + encodeURIComponent(dowUrl));
      const dowData = await dowResponse.json();
      const dowPrice = dowData.chart?.result?.[0]?.meta?.regularMarketPrice;
      
      if (!dowPrice) {
        throw new Error('Failed to fetch Dow Jones index');
      }
      console.log('✅ Dow Jones:', dowPrice);
      
      // Calculate ratios
      const goldSilverRatio = goldPrice / silverPrice;
      const dowGoldRatio = dowPrice / goldPrice;
      
      console.log('📊 Gold:Silver ratio:', goldSilverRatio.toFixed(2));
      console.log('📊 Dow:Gold ratio:', dowGoldRatio.toFixed(2));
      
      // Calculate Bubble Proximity
      // Bubble top indicators: GS ratio ~30, DG ratio ~2
      const bubbleGSRatio = 30;
      const bubbleDGRatio = 2;
      
      // Calculate distance from bubble (0-100 scale)
      // For GS: Current is high (80s), bubble is low (30). As ratio decreases toward 30, bubble risk increases.
      const gsProximity = Math.max(0, Math.min(100, ((goldSilverRatio - bubbleGSRatio) / (goldSilverRatio - bubbleGSRatio + 50)) * 100));
      const gsDistanceFromBubble = 100 - gsProximity;
      
      // For DG: Current is high (15-20), bubble is low (2). As ratio decreases toward 2, bubble risk increases.
      const dgProximity = Math.max(0, Math.min(100, ((dowGoldRatio - bubbleDGRatio) / (dowGoldRatio - bubbleDGRatio + 20)) * 100));
      const dgDistanceFromBubble = 100 - dgProximity;
      
      // Overall bubble proximity (average of both indicators)
      const overallBubbleProximity = (gsDistanceFromBubble + dgDistanceFromBubble) / 2;
      
      // Determine bubble risk level
      let bubbleRiskLevel = '';
      let bubbleRiskColor = '';
      if (overallBubbleProximity < 20) {
        bubbleRiskLevel = 'Very Low - Far from bubble territory';
        bubbleRiskColor = '🟢';
      } else if (overallBubbleProximity < 40) {
        bubbleRiskLevel = 'Low - Bubble conditions not present';
        bubbleRiskColor = '🟢';
      } else if (overallBubbleProximity < 60) {
        bubbleRiskLevel = 'Moderate - Some bubble indicators present';
        bubbleRiskColor = '🟡';
      } else if (overallBubbleProximity < 80) {
        bubbleRiskLevel = 'High - Approaching bubble territory';
        bubbleRiskColor = '🟠';
      } else {
        bubbleRiskLevel = 'Very High - Extreme bubble conditions';
        bubbleRiskColor = '🔴';
      }
      
      console.log('⚠️ Bubble Proximity:', overallBubbleProximity.toFixed(1) + '%');
      console.log('⚠️ Risk Level:', bubbleRiskLevel);
      
      // 4. Fetch news from Finnhub (last 24 hours)
      console.log('📰 Fetching precious metals news...');
      
      if (!apiKeys.finnhub) {
        console.warn('⚠️ Finnhub API key not configured, skipping news fetch');
        setRatiosData(prev => ({
          ...prev,
          goldPrice,
          silverPrice,
          dowPrice,
          goldSilverRatio,
          dowGoldRatio,
          bubbleProximity: overallBubbleProximity,
          lastUpdated: new Date().toISOString()
        }));
        setLoadingRatios(false);
        return;
      }
      
      const finnhubApiKey = apiKeys.finnhub;
      const toDate = Math.floor(Date.now() / 1000); // Current time in Unix timestamp
      const fromDate = toDate - (24 * 60 * 60); // 24 hours ago
      
      // Fetch general market news and filter for gold/silver mentions
      const newsUrl = `https://finnhub.io/api/v1/news?category=general&token=${finnhubApiKey}`;
      const newsResponse = await fetch(newsUrl);
      const allNews = await newsResponse.json();
      
      // Filter for gold/silver related news from last 24h
      const relevantNews = allNews.filter(article => {
        const articleTime = article.datetime;
        const isRecent = articleTime >= fromDate;
        const headline = (article.headline || '').toLowerCase();
        const summary = (article.summary || '').toLowerCase();
        const isRelevant = headline.includes('gold') || headline.includes('silver') || 
                         summary.includes('gold') || summary.includes('silver') ||
                         headline.includes('precious metal') || summary.includes('precious metal');
        return isRecent && isRelevant;
      }).slice(0, 10); // Top 10 relevant articles
      
      console.log('✅ Found', relevantNews.length, 'relevant news articles');
      
      // Format the report
      let reportText = `# PRECIOUS METALS MARKET REPORT\n`;
      reportText += `*Generated: ${new Date().toLocaleString('pl-PL')}*\n\n`;
      reportText += `---\n\n`;
      
      reportText += `## 📊 CURRENT MARKET DATA\n\n`;
      reportText += `### Prices (USD per Troy Ounce)\n`;
      reportText += `- **Gold (GC=F)**: $${goldPrice.toFixed(2)}\n`;
      reportText += `- **Silver (SI=F)**: $${silverPrice.toFixed(2)}\n`;
      reportText += `- **Dow Jones (^DJI)**: ${dowPrice.toFixed(2)}\n\n`;
      
      reportText += `---\n\n`;
      
      reportText += `## 🔢 KEY RATIOS\n\n`;
      reportText += `### Gold:Silver Ratio\n`;
      reportText += `**${goldSilverRatio.toFixed(2)}** ounces of silver to 1 ounce of gold\n\n`;
      reportText += `**Historical Context:**\n`;
      reportText += `- **Mean (20-year avg)**: ~65-75\n`;
      reportText += `- **Current Status**: ${goldSilverRatio > 80 ? '🔴 Silver relatively undervalued' : goldSilverRatio < 60 ? '🟢 Silver relatively overvalued' : '🟡 Near historical average'}\n`;
      reportText += `- **Interpretation**: ${goldSilverRatio > 80 ? 'High ratio suggests silver may be a better value buy relative to gold' : goldSilverRatio < 60 ? 'Low ratio suggests gold may be a better value buy relative to silver' : 'Ratio is near long-term average, indicating balanced relative valuation'}\n\n`;
      
      reportText += `### Dow Jones:Gold Ratio\n`;
      reportText += `**${dowGoldRatio.toFixed(2)}** ounces of gold to buy the Dow\n\n`;
      reportText += `**Historical Context:**\n`;
      reportText += `- **Peaks (stock market expensive)**: 40-45 (late 1990s)\n`;
      reportText += `- **Troughs (gold expensive)**: 1-6 (1980, 2011)\n`;
      reportText += `- **Current Status**: ${dowGoldRatio > 25 ? '🔴 Stocks expensive vs gold' : dowGoldRatio < 10 ? '🔴 Gold expensive vs stocks' : '🟡 Moderate valuation'}\n`;
      reportText += `- **Interpretation**: ${dowGoldRatio > 25 ? 'High ratio suggests stocks may be overvalued relative to gold. Consider increasing gold allocation.' : dowGoldRatio < 10 ? 'Low ratio suggests gold may be overvalued relative to stocks. Consider balanced approach.' : 'Moderate ratio suggests relatively balanced valuations between stocks and gold.'}\n\n`;
      
      reportText += `---\n\n`;
      
      reportText += `## ⚠️ BUBBLE PROXIMITY ANALYSIS\n\n`;
      reportText += `### Overall Bubble Risk\n`;
      reportText += `**${bubbleRiskColor} ${bubbleRiskLevel}**\n\n`;
      reportText += `**Bubble Proximity Score:** ${overallBubbleProximity.toFixed(1)}% of historical bubble conditions\n\n`;
      
      reportText += `### Bubble Top Indicators\n`;
      reportText += `Historical precious metals bubble tops are characterized by:\n`;
      reportText += `- **Gold:Silver Ratio** approaching **~30** (extreme silver mania)\n`;
      reportText += `- **Dow:Gold Ratio** approaching **~2** (extreme gold mania relative to stocks)\n\n`;
      
      reportText += `### Current Analysis\n`;
      reportText += `- **Gold:Silver Ratio**: ${goldSilverRatio.toFixed(2)} → Distance from bubble (30): ${Math.abs(goldSilverRatio - bubbleGSRatio).toFixed(1)} points\n`;
      reportText += `  - ${goldSilverRatio > 60 ? '🟢 Well above bubble level - Silver not in mania territory' : goldSilverRatio > 40 ? '🟡 Moderately elevated - Monitor silver sentiment' : '🔴 Approaching bubble level - Extreme silver mania possible'}\n\n`;
      
      reportText += `- **Dow:Gold Ratio**: ${dowGoldRatio.toFixed(2)} → Distance from bubble (2): ${Math.abs(dowGoldRatio - bubbleDGRatio).toFixed(1)} points\n`;
      reportText += `  - ${dowGoldRatio > 10 ? '🟢 Well above bubble level - Gold not in mania territory' : dowGoldRatio > 5 ? '🟡 Moderately elevated - Monitor gold sentiment' : '🔴 Approaching bubble level - Extreme gold mania possible'}\n\n`;
      
      reportText += `### Interpretation\n`;
      if (overallBubbleProximity < 20) {
        reportText += `Current market conditions show no signs of a precious metals bubble. Both ratios are far from historical bubble extremes. This suggests rational pricing and low speculative mania.\n\n`;
      } else if (overallBubbleProximity < 40) {
        reportText += `Market conditions remain relatively calm with low bubble risk. While some indicators may be trending toward extremes, we are still far from bubble territory.\n\n`;
      } else if (overallBubbleProximity < 60) {
        reportText += `Moderate bubble conditions are present. One or both ratios are moving toward historical bubble levels. Monitor sentiment closely and consider taking partial profits if holding precious metals.\n\n`;
      } else if (overallBubbleProximity < 80) {
        reportText += `⚠️ Warning: High bubble risk detected. Ratios are approaching historical bubble extremes. Consider reducing precious metals exposure and taking profits. This level of proximity has preceded major corrections in the past.\n\n`;
      } else {
        reportText += `🚨 ALERT: Extreme bubble conditions present! Ratios are at or near historical bubble top levels. Serious risk of major correction. Strong consideration should be given to reducing or exiting precious metals positions.\n\n`;
      }
      
      reportText += `---\n\n`;
      
      reportText += `## 📰 LATEST NEWS (Last 24 Hours)\n\n`;
      
      if (relevantNews.length === 0) {
        reportText += `*No significant gold or silver news in the last 24 hours.*\n\n`;
      } else {
        relevantNews.forEach((article, index) => {
          const date = new Date(article.datetime * 1000);
          reportText += `### ${index + 1}. ${article.headline}\n`;
          reportText += `**Source:** ${article.source} | **Time:** ${date.toLocaleString('pl-PL')}\n\n`;
          if (article.summary) {
            reportText += `${article.summary}\n\n`;
          }
          if (article.url) {
            reportText += `[Read more →](${article.url})\n\n`;
          }
          reportText += `---\n\n`;
        });
      }
      
      reportText += `## 💡 QUICK INSIGHTS\n\n`;
      reportText += `- **Gold:Silver Ratio**: ${goldSilverRatio.toFixed(2)} - ${goldSilverRatio > 80 ? 'Consider silver for better relative value' : goldSilverRatio < 60 ? 'Consider gold for better relative value' : 'Both metals fairly valued relative to each other'}\n`;
      reportText += `- **Dow:Gold Ratio**: ${dowGoldRatio.toFixed(2)} - ${dowGoldRatio > 25 ? 'Consider increasing gold allocation as hedge' : dowGoldRatio < 10 ? 'Stocks may offer better value than gold' : 'Maintain balanced portfolio'}\n`;
      reportText += `- **News Sentiment**: ${relevantNews.length > 0 ? `${relevantNews.length} recent articles found. Review above for market sentiment.` : 'Quiet news day for precious metals'}\n\n`;
      
      reportText += `---\n\n`;
      reportText += `*Data sources: Yahoo Finance (prices), Finnhub (news)*\n`;
      reportText += `*Disclaimer: This is informational only, not investment advice.*\n`;
      
      setPMReportContent(reportText);
      console.log('✅ Precious Metals Market Report generated successfully');
      
    } catch (error) {
      console.error('❌ Error generating Precious Metals Report:', error);
      alert(`Failed to generate report: ${error.message}\n\nPlease try again.`);
    } finally {
      setGeneratingPMReport(false);
    }
  };

  const analyzePosition = async (position) => {
    if (!position || !position.symbol) {
      alert('Invalid position data');
      return;
    }
    
    setAnalyzingPosition(position.id);
    
    try {
      console.log('🔍 Starting comprehensive analysis for:', position.symbol);
      
      if (!apiKeys.finnhub || !apiKeys.groq) {
        alert('❌ Missing API keys!\n\nPlease configure Finnhub and Groq API keys in Settings to use position analysis.');
        setAnalyzingPosition(null);
        return;
      }
      
      const finnhubApiKey = apiKeys.finnhub;
      const groqApiKey = apiKeys.groq;
      const isWatchlistItem = !position.quantity;
      
      // Extract base symbol for API calls
      const [baseSymbol, exchange] = position.symbol.split('.');
      const finnhubSymbol = exchange && exchange !== 'US' ? `${baseSymbol}.${exchange}` : baseSymbol;
      
      // Step 1: Gather basic position data
      let positionData = {
        symbol: position.symbol,
        name: position.name,
        type: position.type,
        subType: position.subType || null,
        tags: position.tags || []
      };
      
      if (!isWatchlistItem) {
        const totalValue = position.quantity * position.currentPrice;
        const totalValuePLN = toPLN(totalValue, position);
        const priceInfo = displayPriceData[position.symbol];
        const change24h = priceInfo?.change24h || 0;
        const gainLoss = ((position.currentPrice - position.avgPrice) / position.avgPrice) * 100;
        
        positionData = {
          ...positionData,
          quantity: position.quantity,
          avgPrice: position.avgPrice,
          currentPrice: position.currentPrice,
          totalValue: totalValue,
          totalValuePLN: totalValuePLN,
          change24h: change24h,
          gainLossPercent: gainLoss
        };
      } else {
        const priceInfo = displayWatchlistPriceData[position.symbol];
        const currentPrice = priceInfo?.currentPrice || position.currentPrice || 0;
        const change24h = priceInfo?.change24h || position.change24h || 0;
        
        positionData = {
          ...positionData,
          currentPrice: currentPrice,
          change24h: change24h
        };
      }
      
      // Step 2: Fetch Finnhub Company Metrics (P/E, P/S, etc.)
      console.log('📊 Fetching Finnhub metrics...');
      let finnhubMetrics = null;
      try {
        const metricsResponse = await fetch(
          `https://finnhub.io/api/v1/stock/metric?symbol=${finnhubSymbol}&metric=all&token=${finnhubApiKey}`
        );
        if (metricsResponse.ok) {
          const metricsData = await metricsResponse.json();
          finnhubMetrics = metricsData.metric || null;
          console.log('✅ Finnhub metrics retrieved');
        }
      } catch (error) {
        console.warn('⚠️ Finnhub metrics fetch failed:', error.message);
      }
      
      // Step 3: Fetch Finnhub Company Profile
      console.log('🏢 Fetching company profile...');
      let companyProfile = null;
      try {
        const profileResponse = await fetch(
          `https://finnhub.io/api/v1/stock/profile2?symbol=${finnhubSymbol}&token=${finnhubApiKey}`
        );
        if (profileResponse.ok) {
          companyProfile = await profileResponse.json();
          console.log('✅ Company profile retrieved');
        }
      } catch (error) {
        console.warn('⚠️ Company profile fetch failed:', error.message);
      }
      
      // Step 4: Fetch Recent News from Finnhub (last 7 days)
      console.log('📰 Fetching recent news...');
      let recentNews = [];
      try {
        const toDate = new Date().toISOString().split('T')[0];
        const fromDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        const newsResponse = await fetch(
          `https://finnhub.io/api/v1/company-news?symbol=${finnhubSymbol}&from=${fromDate}&to=${toDate}&token=${finnhubApiKey}`
        );
        if (newsResponse.ok) {
          const newsData = await newsResponse.json();
          recentNews = newsData.slice(0, 5); // Top 5 news items
          console.log('✅ Recent news retrieved:', recentNews.length, 'articles');
        }
      } catch (error) {
        console.warn('⚠️ News fetch failed:', error.message);
      }
      
      // Step 5: Fetch Analyst Recommendation Trends from Finnhub
      console.log('📊 Fetching analyst recommendation trends...');
      let recommendationTrends = [];
      try {
        const recommendationResponse = await fetch(
          `https://finnhub.io/api/v1/stock/recommendation?symbol=${finnhubSymbol}&token=${finnhubApiKey}`
        );
        if (recommendationResponse.ok) {
          const recommendationData = await recommendationResponse.json();
          recommendationTrends = recommendationData.slice(0, 6); // Last 6 months/periods
          console.log('✅ Recommendation trends retrieved:', recommendationTrends.length, 'periods');
        }
      } catch (error) {
        console.warn('⚠️ Recommendation trends fetch failed:', error.message);
      }
      
      // Step 6: Fetch Yahoo Finance data via CORS proxy
      console.log('📈 Fetching Yahoo Finance data...');
      let yahooData = null;
      try {
        const yahooSymbol = finnhubSymbol.replace('.', '-');
        const corsProxy = CORS_PROXY;
        const yahooUrl = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${yahooSymbol}?modules=defaultKeyStatistics,financialData,summaryDetail`;
        
        const yahooResponse = await fetch(corsProxy + encodeURIComponent(yahooUrl));
        if (yahooResponse.ok) {
          const data = await yahooResponse.json();
          yahooData = data.quoteSummary?.result?.[0] || null;
          console.log('✅ Yahoo Finance data retrieved');
        }
      } catch (error) {
        console.warn('⚠️ Yahoo Finance fetch failed:', error.message);
      }
      
      // Step 7: Compile comprehensive data for AI analysis
      console.log('🤖 Preparing comprehensive analysis prompt...');
      
      let analysisPrompt = `You are a professional financial analyst. Provide a comprehensive analysis of this investment position using all available data.\n\n`;
      
      // Position Information
      analysisPrompt += `POSITION INFORMATION:\n`;
      analysisPrompt += `- Symbol: ${positionData.symbol}\n`;
      analysisPrompt += `- Company: ${positionData.name}\n`;
      analysisPrompt += `- Asset Type: ${positionData.type}\n`;
      if (positionData.subType) analysisPrompt += `- Sub-Type: ${positionData.subType}\n`;
      if (positionData.tags.length > 0) analysisPrompt += `- Tags: ${positionData.tags.join(', ')}\n`;
      
      if (!isWatchlistItem) {
        analysisPrompt += `- Quantity Owned: ${positionData.quantity}\n`;
        analysisPrompt += `- Average Purchase Price: ${withCurrency(positionData.avgPrice.toFixed(2), getCurrency(position))}\n`;
        analysisPrompt += `- Current Price: ${withCurrency(positionData.currentPrice.toFixed(2), getCurrency(position))}\n`;
        analysisPrompt += `- Total Position Value: ${withCurrency(positionData.totalValue.toFixed(2), getCurrency(position))} (${positionData.totalValuePLN.toFixed(2)} PLN)\n`;
        analysisPrompt += `- Gain/Loss: ${positionData.gainLossPercent >= 0 ? '+' : ''}${positionData.gainLossPercent.toFixed(2)}%\n`;
        analysisPrompt += `- 24h Price Change: ${positionData.change24h >= 0 ? '+' : ''}${positionData.change24h.toFixed(2)}%\n`;
      } else {
        analysisPrompt += `- Current Price: ${positionData.currentPrice > 0 ? withCurrency(positionData.currentPrice.toFixed(2), getCurrency(position)) : 'N/A'}\n`;
        analysisPrompt += `- 24h Change: ${positionData.change24h >= 0 ? '+' : ''}${positionData.change24h.toFixed(2)}%\n`;
      }
      analysisPrompt += `\n`;
      
      // Company Profile
      if (companyProfile && companyProfile.name) {
        analysisPrompt += `COMPANY PROFILE:\n`;
        analysisPrompt += `- Industry: ${companyProfile.finnhubIndustry || 'N/A'}\n`;
        analysisPrompt += `- Country: ${companyProfile.country || 'N/A'}\n`;
        analysisPrompt += `- Market Cap: $${companyProfile.marketCapitalization ? (companyProfile.marketCapitalization * 1000000).toLocaleString() : 'N/A'}\n`;
        analysisPrompt += `- IPO Date: ${companyProfile.ipo || 'N/A'}\n`;
        if (companyProfile.weburl) analysisPrompt += `- Website: ${companyProfile.weburl}\n`;
        analysisPrompt += `\n`;
      }
      
      // Key Financial Metrics from Finnhub
      if (finnhubMetrics) {
        analysisPrompt += `KEY FINANCIAL METRICS:\n`;
        if (finnhubMetrics.peNormalizedAnnual) analysisPrompt += `- P/E Ratio: ${finnhubMetrics.peNormalizedAnnual.toFixed(2)}\n`;
        if (finnhubMetrics.pbAnnual) analysisPrompt += `- P/B Ratio: ${finnhubMetrics.pbAnnual.toFixed(2)}\n`;
        if (finnhubMetrics.psAnnual) analysisPrompt += `- P/S Ratio: ${finnhubMetrics.psAnnual.toFixed(2)}\n`;
        if (finnhubMetrics.dividendYieldIndicatedAnnual) analysisPrompt += `- Dividend Yield: ${(finnhubMetrics.dividendYieldIndicatedAnnual * 100).toFixed(2)}%\n`;
        if (finnhubMetrics.beta) analysisPrompt += `- Beta: ${finnhubMetrics.beta.toFixed(2)}\n`;
        if (finnhubMetrics['52WeekHigh']) analysisPrompt += `- 52-Week High: $${finnhubMetrics['52WeekHigh'].toFixed(2)}\n`;
        if (finnhubMetrics['52WeekLow']) analysisPrompt += `- 52-Week Low: $${finnhubMetrics['52WeekLow'].toFixed(2)}\n`;
        if (finnhubMetrics.epsAnnual) analysisPrompt += `- EPS (Annual): $${finnhubMetrics.epsAnnual.toFixed(2)}\n`;
        if (finnhubMetrics.roaAnnual) analysisPrompt += `- ROA: ${(finnhubMetrics.roaAnnual * 100).toFixed(2)}%\n`;
        if (finnhubMetrics.roeAnnual) analysisPrompt += `- ROE: ${(finnhubMetrics.roeAnnual * 100).toFixed(2)}%\n`;
        analysisPrompt += `\n`;
      }
      
      // Yahoo Finance Fundamentals
      if (yahooData) {
        analysisPrompt += `ADDITIONAL FUNDAMENTALS (Yahoo Finance):\n`;
        
        if (yahooData.financialData) {
          const fd = yahooData.financialData;
          if (fd.currentPrice) analysisPrompt += `- Current Price (Yahoo): $${fd.currentPrice.raw.toFixed(2)}\n`;
          if (fd.targetMeanPrice) analysisPrompt += `- Analyst Target Price: $${fd.targetMeanPrice.raw.toFixed(2)}\n`;
          if (fd.recommendationKey) analysisPrompt += `- Analyst Recommendation: ${fd.recommendationKey}\n`;
          if (fd.revenueGrowth) analysisPrompt += `- Revenue Growth: ${(fd.revenueGrowth.raw * 100).toFixed(2)}%\n`;
          if (fd.earningsGrowth) analysisPrompt += `- Earnings Growth: ${(fd.earningsGrowth.raw * 100).toFixed(2)}%\n`;
          if (fd.profitMargins) analysisPrompt += `- Profit Margin: ${(fd.profitMargins.raw * 100).toFixed(2)}%\n`;
        }
        
        if (yahooData.defaultKeyStatistics) {
          const ks = yahooData.defaultKeyStatistics;
          if (ks.forwardPE) analysisPrompt += `- Forward P/E: ${ks.forwardPE.raw.toFixed(2)}\n`;
          if (ks.pegRatio) analysisPrompt += `- PEG Ratio: ${ks.pegRatio.raw.toFixed(2)}\n`;
        }
        
        analysisPrompt += `\n`;
      }
      
      // Recent News
      if (recentNews.length > 0) {
        analysisPrompt += `RECENT NEWS (Last 7 Days):\n`;
        recentNews.forEach((news, idx) => {
          const newsDate = new Date(news.datetime * 1000).toLocaleDateString();
          analysisPrompt += `${idx + 1}. [${newsDate}] ${news.headline}\n`;
          if (news.summary) analysisPrompt += `   Summary: ${news.summary.substring(0, 150)}...\n`;
        });
        analysisPrompt += `\n`;
      }
      
      // Analyst Recommendation Trends
      if (recommendationTrends.length > 0) {
        analysisPrompt += `ANALYST RECOMMENDATION TRENDS:\n`;
        analysisPrompt += `(Most recent periods, showing buy/hold/sell/strongBuy/strongSell counts)\n`;
        recommendationTrends.forEach((rec, idx) => {
          const period = rec.period || 'N/A';
          const strongBuy = rec.strongBuy || 0;
          const buy = rec.buy || 0;
          const hold = rec.hold || 0;
          const sell = rec.sell || 0;
          const strongSell = rec.strongSell || 0;
          const total = strongBuy + buy + hold + sell + strongSell;
          
          analysisPrompt += `${idx + 1}. Period: ${period}\n`;
          analysisPrompt += `   Strong Buy: ${strongBuy} | Buy: ${buy} | Hold: ${hold} | Sell: ${sell} | Strong Sell: ${strongSell}\n`;
          if (total > 0) {
            const bullishPercent = ((strongBuy + buy) / total * 100).toFixed(1);
            const bearishPercent = ((sell + strongSell) / total * 100).toFixed(1);
            analysisPrompt += `   Bullish: ${bullishPercent}% | Neutral: ${((hold / total) * 100).toFixed(1)}% | Bearish: ${bearishPercent}%\n`;
          }
        });
        analysisPrompt += `\n`;
      }
      
      // Analysis request
      analysisPrompt += `ANALYSIS REQUEST:\n`;
      analysisPrompt += `Based on all the data above, provide a comprehensive investment analysis covering:\n`;
      analysisPrompt += `1. **Company Overview** - Brief description of the business and its position in the industry\n`;
      analysisPrompt += `2. **Valuation Analysis** - Assessment of current valuation metrics (P/E, P/S, P/B) and whether the stock is overvalued, fairly valued, or undervalued\n`;
      analysisPrompt += `3. **Financial Health** - Analysis of profitability, growth rates, and financial stability\n`;
      analysisPrompt += `4. **Analyst Sentiment** - Analysis of analyst recommendation trends, consensus rating, and any shifts in sentiment over recent periods\n`;
      analysisPrompt += `5. **Technical Position** - Current price relative to 52-week range, momentum indicators\n`;
      analysisPrompt += `6. **Recent Developments** - Key insights from recent news that might impact the stock\n`;
      analysisPrompt += `7. **Risk Assessment** - Key risks and concerns for this investment\n`;
      analysisPrompt += `8. **Recommendation** - Clear buy/hold/sell recommendation with specific reasoning\n`;
      
      if (!isWatchlistItem) {
        analysisPrompt += `9. **Position Management** - Specific advice for managing this existing position (hold, add more, trim, exit)\n`;
      }
      
      console.log('📤 Sending to Groq AI for analysis...');
      
      // Step 7: Generate AI Analysis
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${groqApiKey}`
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [
            {
              role: 'system',
              content: 'You are a professional financial analyst with expertise in equity research, fundamental analysis, and portfolio management. Provide detailed, data-driven analysis with clear reasoning and actionable recommendations.'
            },
            {
              role: 'user',
              content: analysisPrompt
            }
          ],
          temperature: 0.3,
          max_tokens: 2048
        })
      });
      
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('API authentication error. Please check the API key.');
        }
        throw new Error(`Groq API error: ${response.status}`);
      }
      
      const data = await response.json();
      const analysis = data.choices?.[0]?.message?.content || '';
      
      if (analysis) {
        console.log('✅ Comprehensive analysis generated successfully');
        setAiAnalysis(prev => ({
          ...prev,
          [position.id]: analysis
        }));
        setShowAnalysis(position.id);
      } else {
        throw new Error('No analysis content received from AI');
      }
      
    } catch (error) {
      console.error('❌ Error in comprehensive analysis:', error);
      alert(`Failed to analyze position: ${error.message}`);
    } finally {
      setAnalyzingPosition(null);
    }
  };

        const fetchAllPrices = async () => {
    if (displayPositions.length === 0) {
      console.log('No positions to fetch prices for');
      return;
    }
    
    // Filter positions for price tracking
    // Include: positions with symbols (not Cash/Crypto) OR positions with SPOT tag
    const tradablePositions = displayPositions.filter(p => {
      const hasSpotTag = p.tags && p.tags.includes('SPOT');
      const isNormalTradable = !isValueOnly(p) && p.symbol && p.symbol.trim() !== '';
      return isNormalTradable || (hasSpotTag && p.symbol && p.symbol.trim() !== '');
    });
    
    if (tradablePositions.length === 0) {
      console.log('No tradable positions with symbols to fetch prices for');
      return;
    }
    
    console.log('🔄 Starting to fetch prices for', tradablePositions.length, 'tradable positions');
    setLoadingPrices(true);

    // Collect price updates during fetch
    const priceUpdates = {};

    // Fetch prices asynchronously - update UI as each completes
    const fetchPromises = tradablePositions.map(async (pos) => {
      try {
        // Check if this is a SPOT-tagged position
        const hasSpotTag = pos.tags && pos.tags.includes('SPOT');
        
        // Parse symbol format: SYMBOL.EXCHANGE (e.g., AAPL.US, GDXJ.UK, XAG for spot commodities)
        const [baseSymbol, exchange] = pos.symbol.split('.');
        
        console.log(`📊 Fetching price for ${pos.symbol} (${baseSymbol} on ${exchange || 'default'}${hasSpotTag ? ' [SPOT]' : ''})`);

        // Handle crypto separately (unless it has SPOT tag)
        if ((exchange === 'CRYPTO' || pos.type === 'crypto') && !hasSpotTag) {
          const symbolMap = {
            'BTC': 'bitcoin', 'ETH': 'ethereum', 'BNB': 'binancecoin',
            'SOL': 'solana', 'XRP': 'ripple', 'ADA': 'cardano', 'DOGE': 'dogecoin',
          };
          
          const coinId = symbolMap[baseSymbol] || baseSymbol.toLowerCase();
          const cryptoResponse = await fetch(
            `https://api.coingecko.com/api/v3/simple/price?ids=${coinId}&vs_currencies=usd&include_24hr_change=true`
          );

          if (cryptoResponse.ok) {
            const cryptoData = await cryptoResponse.json();
            if (cryptoData[coinId]) {
              const priceUpdate = {
                currentPrice: cryptoData[coinId].usd,
                currency: 'USD',
                change24h: cryptoData[coinId].usd_24h_change || 0
              };
              
              // Store for batch update
              priceUpdates[pos.symbol] = priceUpdate;
              
              // Update state immediately for display
              priceUpdates[pos.symbol] = priceUpdate;
              setPriceData(prev => ({ ...prev, [pos.symbol]: priceUpdate }));
              console.log(`✨ Price for ${pos.symbol}:`, priceUpdate);
            }
          }
        } else if (hasSpotTag && !exchange) {
          // SPOT-tagged positions without exchange - commodities
          // Check if it's Gold or Silver with SPOT tag -> fetch futures prices
          
          if (pos.subType === 'Gold' || pos.subType === 'Silver') {
            console.log(`🔄 Fetching futures price for SPOT ${pos.subType}...`);
            
            // Use futures symbols: GC=F for gold, SI=F for silver
            const futuresSymbol = pos.subType === 'Gold' ? 'GC=F' : 'SI=F';
            const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${futuresSymbol}?interval=1m`;
            const corsProxy = CORS_PROXY;
            
            try {
              const response = await fetch(corsProxy + encodeURIComponent(yahooUrl));
              
              if (response.ok) {
                const yahooData = await response.json();
                
                if (yahooData.chart?.result?.[0]) {
                  const quote = yahooData.chart.result[0].meta;
                  
                  if (quote?.regularMarketPrice) {
                    const futuresPrice = quote.regularMarketPrice;
                    const prevClose = quote.chartPreviousClose || quote.previousClose;
                    
                    const priceUpdate = {
                      currentPrice: futuresPrice,
                      currency: 'USD',
                      change24h: prevClose ? 
                        ((futuresPrice - prevClose) / prevClose * 100) : 0
                    };
                    
                    priceUpdates[pos.symbol] = priceUpdate;
                    setPriceData(prev => ({ ...prev, [pos.symbol]: priceUpdate }));
                    console.log(`✨ SPOT ${pos.subType} futures price (${futuresSymbol}): $${futuresPrice.toFixed(2)}/oz (${priceUpdate.change24h >= 0 ? '+' : ''}${priceUpdate.change24h.toFixed(2)}%)`);
                    
                    // Also update the position's current price (converted if the position isn't kept in USD)
                    setPositions(prevPositions => 
                      prevPositions.map(p => 
                        p.id === pos.id 
                          ? { ...p, currentPrice: convertCurrency(futuresPrice, 'USD', getCurrency(p)) }
                          : p
                      )
                    );
                  } else {
                    console.warn(`⚠️ No valid futures price for ${futuresSymbol}`);
                  }
                } else {
                  console.warn(`⚠️ No chart data for ${futuresSymbol}`);
                }
              } else {
                console.error(`❌ Failed to fetch ${futuresSymbol}, status:`, response.status);
              }
            } catch (error) {
              console.error(`❌ Error fetching futures price for ${pos.subType}:`, error);
            }
          } else {
            // Other SPOT commodities - manual update recommended
            console.log(`ℹ️ SPOT commodity ${pos.symbol} - manual price update recommended`);
            console.log(`📊 Current price: $${pos.currentPrice}/oz`);
            console.log(`💡 Update prices at: Kitco.com, GoldPrice.org, or BullionVault.com`);
          }
          
        } else if (exchange === 'DE') {
          // German stocks: Use Yahoo Finance with .DE suffix (Frankfurt/Xetra)
          console.log(`🔄 Using Yahoo Finance for German stock ${pos.symbol}...`);
          
          const yahooSymbol = `${baseSymbol}.DE`;
          const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${yahooSymbol}`;
          const corsProxy = CORS_PROXY;
          
          const response = await fetch(corsProxy + encodeURIComponent(yahooUrl));
          
          console.log(`✅ Yahoo Finance response for ${yahooSymbol}:`, response.status);
          
          if (response.ok) {
            const yahooData = await response.json();
            console.log(`📊 Yahoo Finance data for ${yahooSymbol}:`, yahooData);
            
            if (yahooData.chart?.result?.[0]) {
              const quote = yahooData.chart.result[0].meta;
              
              if (quote?.regularMarketPrice) {
                // Yahoo Finance returns German stocks in EUR
                const priceEUR = quote.regularMarketPrice;
                const prevCloseEUR = quote.chartPreviousClose;
                
                const priceUpdate = {
                  currentPrice: priceEUR, // Store EUR price directly
                  currency: (readYahooMeta(quote) || {}).currency || 'EUR',
                  change24h: prevCloseEUR ? 
                    ((priceEUR - prevCloseEUR) / prevCloseEUR * 100) : 0
                };
                
                priceUpdates[pos.symbol] = priceUpdate;
                setPriceData(prev => ({ ...prev, [pos.symbol]: priceUpdate }));
                console.log(`✨ Price for ${pos.symbol} (Yahoo Finance .DE): €${priceEUR.toFixed(2)}`);
              } else {
                console.warn(`⚠️ No valid price data for ${yahooSymbol}`);
              }
            } else {
              console.warn(`⚠️ No chart data for ${yahooSymbol}`);
            }
          } else {
            console.error(`❌ Yahoo Finance failed for ${yahooSymbol}, status:`, response.status);
          }
          
        } else if (exchange === 'MI') {
          // Italian stocks: Use Yahoo Finance with .MI suffix (Milan Stock Exchange)
          console.log(`🔄 Using Yahoo Finance for Italian stock ${pos.symbol}...`);
          
          const yahooSymbol = `${baseSymbol}.MI`;
          const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${yahooSymbol}`;
          const corsProxy = CORS_PROXY;
          
          const response = await fetch(corsProxy + encodeURIComponent(yahooUrl));
          
          console.log(`✅ Yahoo Finance response for ${yahooSymbol}:`, response.status);
          
          if (response.ok) {
            const yahooData = await response.json();
            console.log(`📊 Yahoo Finance data for ${yahooSymbol}:`, yahooData);
            
            if (yahooData.chart?.result?.[0]) {
              const quote = yahooData.chart.result[0].meta;
              
              if (quote?.regularMarketPrice) {
                // Yahoo Finance returns Italian stocks in EUR
                const priceEUR = quote.regularMarketPrice;
                const prevCloseEUR = quote.chartPreviousClose;
                
                const priceUpdate = {
                  currentPrice: priceEUR, // Store EUR price directly
                  currency: (readYahooMeta(quote) || {}).currency || 'EUR',
                  change24h: prevCloseEUR ? 
                    ((priceEUR - prevCloseEUR) / prevCloseEUR * 100) : 0
                };
                
                priceUpdates[pos.symbol] = priceUpdate;
                setPriceData(prev => ({ ...prev, [pos.symbol]: priceUpdate }));
                console.log(`✨ Price for ${pos.symbol} (Yahoo Finance .MI): €${priceEUR.toFixed(2)}`);
              } else {
                console.warn(`⚠️ No valid price data for ${yahooSymbol}`);
              }
            } else {
              console.warn(`⚠️ No chart data for ${yahooSymbol}`);
            }
          } else {
            console.error(`❌ Yahoo Finance failed for ${yahooSymbol}, status:`, response.status);
          }
          
        } else if (exchange === 'PL') {
          // Polish stocks: Use Yahoo Finance with .WA suffix (Warsaw Stock Exchange)
          console.log(`🔄 Using Yahoo Finance for Polish stock ${pos.symbol}...`);
          
          const yahooSymbol = `${baseSymbol}.WA`;
          const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${yahooSymbol}`;
          const corsProxy = CORS_PROXY;
          
          const response = await fetch(corsProxy + encodeURIComponent(yahooUrl));
          
          console.log(`✅ Yahoo Finance response for ${yahooSymbol}:`, response.status);
          
          if (response.ok) {
            const yahooData = await response.json();
            console.log(`📊 Yahoo Finance data for ${yahooSymbol}:`, yahooData);
            
            if (yahooData.chart?.result?.[0]) {
              const quote = yahooData.chart.result[0].meta;
              
              if (quote?.regularMarketPrice) {
                // Yahoo Finance returns Polish stocks in PLN
                // Store in PLN directly (their native currency)
                const pricePLN = quote.regularMarketPrice;
                const prevClosePLN = quote.chartPreviousClose;
                
                const priceUpdate = {
                  currentPrice: pricePLN, // Store in PLN
                  currency: 'PLN',
                  change24h: prevClosePLN ? 
                    ((pricePLN - prevClosePLN) / prevClosePLN * 100) : 0
                };
                
                priceUpdates[pos.symbol] = priceUpdate;
              setPriceData(prev => ({ ...prev, [pos.symbol]: priceUpdate }));
                console.log(`✨ Price for ${pos.symbol} (Yahoo Finance .WA): ${pricePLN.toFixed(2)} PLN`);
              } else {
                console.warn(`⚠️ No valid price data for ${yahooSymbol}`);
              }
            } else {
              console.warn(`⚠️ No chart data for ${yahooSymbol}`);
            }
          } else {
            console.error(`❌ Yahoo Finance failed for ${yahooSymbol}, status:`, response.status);
          }
          
        } else if (exchange === 'UK' || exchange === 'L') {
          // UK stocks: Use Yahoo Finance
          console.log(`🔄 Using Yahoo Finance for ${pos.symbol}...`);
          
          const yahooSymbol = `${baseSymbol}.L`;
          const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${yahooSymbol}`;
          const corsProxy = CORS_PROXY;
          
          const yahooResponse = await fetch(corsProxy + encodeURIComponent(yahooUrl));
          
          if (yahooResponse.ok) {
            const yahooData = await yahooResponse.json();
            
            if (yahooData.chart?.result?.[0]) {
              const quote = yahooData.chart.result[0].meta;
              
              const q = readYahooMeta(quote);
              if (q) {
                // London quotes can be in pence (GBp): readYahooMeta converts them to pounds
                const priceUpdate = {
                  currentPrice: q.price,
                  currency: q.currency || 'GBP',
                  change24h: q.prevClose ? ((q.price - q.prevClose) / q.prevClose * 100) : 0
                };
                
                // Update state immediately
                priceUpdates[pos.symbol] = priceUpdate;
              setPriceData(prev => ({ ...prev, [pos.symbol]: priceUpdate }));
                console.log(`✨ Price for ${pos.symbol} (Yahoo Finance):`, priceUpdate);
              }
            }
          } else {
            console.error(`❌ Yahoo Finance failed for ${yahooSymbol}`);
          }
          
        } else {
          // US stocks or no exchange: Use Finnhub
          if (!apiKeys.finnhub) {
            console.warn(`⚠️ Finnhub API key not configured, skipping ${pos.symbol}`);
            return; // Skip this position
          }
          
          const apiKey = apiKeys.finnhub;
          const symbol = exchange && exchange !== 'US' ? `${baseSymbol}.${exchange}` : baseSymbol;
          
          const response = await fetch(
            `https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${apiKey}`
          );
          
          if (response.ok) {
            const data = await response.json();
            
            if (data.c && data.c > 0) {
              const priceUpdate = {
                currentPrice: data.c,
                currency: !exchange || exchange === 'US' ? 'USD' : null,
                change24h: data.pc ? ((data.c - data.pc) / data.pc * 100) : (data.dp || 0)
              };
              
              // Update state immediately
              priceUpdates[pos.symbol] = priceUpdate;
              setPriceData(prev => ({ ...prev, [pos.symbol]: priceUpdate }));
              console.log(`✨ Price for ${pos.symbol} (Finnhub):`, priceUpdate);
            } else {
              console.warn(`⚠️ No valid price data for ${symbol}`);
            }
          } else {
            console.error(`❌ Finnhub failed for ${symbol}, status:`, response.status);
          }
        }
      } catch (error) {
        console.error(`❌ Error fetching price for ${pos.symbol}:`, error);
      }
    });

    // Wait for all to complete, then stop loading
    await Promise.all(fetchPromises);
    
    // Update positions with the fetched prices, respecting currencies:
    // - quote in the position's currency: use it as is
    // - position with a chosen currency (fxv): convert the quote into that currency
    // - older position (currency was never chosen): adopt the instrument's real trading currency;
    //   it then shows up in the currency review so the average price can be confirmed
    setPositions(prevPositions => 
      prevPositions.map(pos => {
        const newPriceInfo = priceUpdates[pos.symbol];
        if (!(newPriceInfo && newPriceInfo.currentPrice)) return pos;
        const quoteCcy = newPriceInfo.currency || null;
        const posCcy = getCurrency(pos);
        console.log(`💰 Updating ${pos.symbol} price: ${pos.currentPrice} → ${newPriceInfo.currentPrice} ${quoteCcy || '(currency unknown)'}`);
        if (!quoteCcy || quoteCcy === posCcy) {
          return { ...pos, currentPrice: newPriceInfo.currentPrice };
        }
        if (pos.fxv) {
          return { ...pos, currentPrice: convertCurrency(newPriceInfo.currentPrice, quoteCcy, posCcy) };
        }
        return {
          ...pos,
          currentPrice: newPriceInfo.currentPrice,
          currency: quoteCcy,
          currencyBefore: pos.currencyBefore || legacyCurrency(pos)
        };
      })
    );
    
    setLoadingPrices(false);
    setLastPriceUpdate(new Date());
    console.log('✅ All price updates complete and positions updated');
    console.log('💾 Positions will be auto-saved to localStorage by useEffect');
  };

  

  

  

  const addPosition = () => {
    // Cash and crypto coins: only name and totalValue are required (crypto ETFs/ETPs are saved like stocks below)
    if (isValueOnly(newPosition)) {
      if (!newPosition.name || !newPosition.totalValue) {
        alert('Please enter name and total value');
        return;
      }
      
      // Cash/Crypto is stored as one unit worth the total value, in the chosen currency
      const plnValue = parseFloat(newPosition.totalValue);
      
      const position = {
        id: Date.now(),
        // Crypto may have an optional symbol (label only: crypto isn't price-fetched)
        symbol: newPosition.type === 'Crypto' ? (newPosition.symbol || '').trim().toUpperCase() : '',
        name: newPosition.name,
        type: newPosition.type,
        quantity: 1,
        avgPrice: plnValue,
        currentPrice: plnValue,
        totalValue: plnValue,
        currency: formCurrency,
        fxv: 2
      };
      
      position.tags = newPosition.tags || [];
      
      setPositions([...positions, position]);
      setNewPosition({ symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: [], quantity: '', avgPrice: '', currentPrice: '', totalValue: '', currency: '' });
      setShowAddPosition(false);
      return;
    }
    
    // For all other types, require name, quantity, and avgPrice (symbol is optional)
    if (newPosition.name && newPosition.quantity && newPosition.avgPrice && newPosition.type) {
      // Parse prices
      let avgPrice = parseFloat(newPosition.avgPrice);
      let currentPrice = parseFloat(newPosition.currentPrice) || avgPrice;
      
      // Currency chosen in the form (or suggested from symbol and type)
      const currency = formCurrency;
      
      const position = {
        id: Date.now(),
        symbol: newPosition.symbol ? newPosition.symbol.toUpperCase() : '',
        name: newPosition.name,
        type: newPosition.type,
        quantity: parseFloat(newPosition.quantity),
        avgPrice: avgPrice,
        currentPrice: currentPrice,
        currency: currency,
        fxv: 2
      };
      
      // Add subType for Precious Metals
      if (newPosition.type === 'Precious Metals' && newPosition.subType) {
        position.subType = newPosition.subType;
      }
      
      position.tags = newPosition.tags || [];
      
      setPositions([...positions, position]);
      setNewPosition({ symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: [], quantity: '', avgPrice: '', currentPrice: '', totalValue: '', currency: '' });
      setShowAddPosition(false);
    }
  };

  const startEditPosition = (pos) => {
    setEditingPosition(pos.id);
    setShowEditPosition(true);
    
    // For Cash/Crypto positions, show PLN value (totalValue)
    let totalValueForEdit = '';
    if (isValueOnly(pos)) {
      totalValueForEdit = pos.totalValue ? pos.totalValue.toString() : '';
    } else if (pos.totalValue) {
      totalValueForEdit = pos.totalValue.toString();
    }
    
    // Prices are already in their native currency (PLN for PL stocks/Cash, USD for others)
    // No conversion needed for editing
    let avgPriceForEdit = pos.avgPrice ? pos.avgPrice.toString() : '';
    let currentPriceForEdit = pos.currentPrice ? pos.currentPrice.toString() : '';
    
    setNewPosition({
      symbol: pos.symbol || '',
      name: pos.name,
      type: pos.type,
      subType: pos.subType || '',
      tags: pos.tags || [],
      quantity: pos.quantity ? pos.quantity.toString() : '',
      avgPrice: avgPriceForEdit,
      currentPrice: currentPriceForEdit,
      totalValue: totalValueForEdit,
      currency: getCurrency(pos)
    });
    
    // Scroll to top smoothly
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const updatePosition = () => {
    // Cash and crypto coins (crypto ETFs/ETPs are updated like stocks below)
    if (isValueOnly(newPosition)) {
      if (!newPosition.name || !newPosition.totalValue) return;
      
      // Cash/Crypto is stored in PLN directly
      const plnValue = parseFloat(newPosition.totalValue);
      
      setPositions(displayPositions.map(pos => 
        pos.id === editingPosition 
          ? {
              ...pos,
              symbol: newPosition.type === 'Crypto' ? (newPosition.symbol || '').trim().toUpperCase() : '',
              name: newPosition.name,
              type: newPosition.type,
              tags: newPosition.tags || [],
              quantity: 1,
              avgPrice: plnValue,
              currentPrice: plnValue,
              totalValue: plnValue,
              currency: formCurrency,
              fxv: 2
            }
          : pos
      ));
      setEditingPosition(null);
      setShowEditPosition(false);
      setNewPosition({ symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: [], quantity: '', avgPrice: '', currentPrice: '', totalValue: '', currency: '' });
      return;
    }
    
    // For all other types, require name, quantity, and avgPrice (symbol is optional)
    if (newPosition.name && newPosition.quantity && newPosition.avgPrice && newPosition.type) {
      // Parse prices
      let avgPrice = parseFloat(newPosition.avgPrice);
      let currentPrice = parseFloat(newPosition.currentPrice) || avgPrice;
      
      // Currency chosen in the form
      const currency = formCurrency;
      
      setPositions(displayPositions.map(pos => 
        pos.id === editingPosition 
          ? {
              ...pos,
              symbol: newPosition.symbol ? newPosition.symbol.toUpperCase() : '',
              name: newPosition.name,
              type: newPosition.type,
              subType: newPosition.type === 'Precious Metals' ? newPosition.subType : undefined,
              tags: newPosition.tags || [],
              quantity: parseFloat(newPosition.quantity),
              avgPrice: avgPrice,
              currentPrice: currentPrice,
              currency: currency,
              fxv: 2
            }
          : pos
      ));
      setEditingPosition(null);
      setShowEditPosition(false);
      setNewPosition({ symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: [], quantity: '', avgPrice: '', currentPrice: '', totalValue: '', currency: '' });
    }
  };

  const cancelEdit = () => {
    setEditingPosition(null);
    setNewPosition({ symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: '', quantity: '', avgPrice: '', currentPrice: '', totalValue: '', currency: '' });
  };

  const deletePosition = (id) => {
    setPositions(displayPositions.filter(p => p.id !== id));
  };

  // Account number formatting utility
  const formatAccountNumber = (accountNumber) => {
    if (!accountNumber) return '';
    // Remove all non-digit characters
    const digits = accountNumber.replace(/\D/g, '');
    // Format as: XX XXXX XXXX XXXX XXXX XXXX XXXX
    if (digits.length <= 2) return digits;
    if (digits.length <= 6) return `${digits.slice(0, 2)} ${digits.slice(2)}`;
    if (digits.length <= 10) return `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6)}`;
    if (digits.length <= 14) return `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6, 10)} ${digits.slice(10)}`;
    if (digits.length <= 18) return `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6, 10)} ${digits.slice(10, 14)} ${digits.slice(14)}`;
    if (digits.length <= 22) return `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6, 10)} ${digits.slice(10, 14)} ${digits.slice(14, 18)} ${digits.slice(18)}`;
    // Full format: 26 digits
    return `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6, 10)} ${digits.slice(10, 14)} ${digits.slice(14, 18)} ${digits.slice(18, 22)} ${digits.slice(22, 26)}`;
  };

  // Accounts functions
  const addAccount = () => {
    if (!newAccount.name || !newAccount.accountNumber) {
      alert('Please fill in account name and account number');
      return;
    }

    const account = {
      id: Date.now(),
      name: newAccount.name.trim(),
      accountNumber: newAccount.accountNumber.trim(),
      link: newAccount.link.trim()
    };

    setAccounts([...accounts, account]);
    setNewAccount({ name: '', accountNumber: '', link: '' });
    setShowAddAccount(false);
  };

  const startEditAccount = (account) => {
    setEditingAccount(account.id);
    setNewAccount({
      name: account.name,
      accountNumber: account.accountNumber,
      link: account.link
    });
  };

  const saveAccountEdit = () => {
    if (!newAccount.name || !newAccount.accountNumber) {
      alert('Please fill in account name and account number');
      return;
    }

    setAccounts(displayAccounts.map(acc =>
      acc.id === editingAccount
        ? {
            ...acc,
            name: newAccount.name.trim(),
            accountNumber: newAccount.accountNumber.trim(),
            link: newAccount.link.trim()
          }
        : acc
    ));
    setEditingAccount(null);
    setNewAccount({ name: '', accountNumber: '', link: '' });
  };

  const cancelAccountEdit = () => {
    setEditingAccount(null);
    setNewAccount({ name: '', accountNumber: '', link: '' });
  };

  const deleteAccount = (id) => {
    if (confirm('Are you sure you want to delete this account?')) {
      setAccounts(accounts.filter(acc => acc.id !== id));
    }
  };

  // Value snapshot functions
  const addSnapshot = (date, value) => {
    const snapshot = {
      id: Date.now(),
      date: date,
      value: parseFloat(value)
    };
    setValueSnapshots(sortSnapshotsByDate([...valueSnapshots, snapshot]));
  };

  const addManualSnapshot = () => {
    if (newSnapshot.date && newSnapshot.value) {
      addSnapshot(newSnapshot.date, newSnapshot.value);
      setNewSnapshot({ date: '', value: '' });
      setShowAddSnapshot(false);
    }
  };

  const deleteSnapshot = async (id) => {
    console.log('=== DELETE SNAPSHOT DEBUG ===');
    console.log('🗑️ Trying to delete snapshot with id:', id, 'Type:', typeof id);
    
    let deletedSnapshot = null;
    
    setValueSnapshots(prevSnapshots => {
      console.log('📊 Current snapshots count:', prevSnapshots.length);
      console.log('📊 All snapshot IDs:', prevSnapshots.map(s => ({ id: s.id, type: typeof s.id, date: s.date })));
      
      // Find the snapshot to delete
      deletedSnapshot = prevSnapshots.find(s => s.id === id);
      console.log('🔍 Found snapshot to delete:', deletedSnapshot);
      
      if (!deletedSnapshot) {
        console.error('❌ ERROR: Snapshot with id', id, 'not found in array!');
        return prevSnapshots; // Return unchanged if not found
      }
      
      // Filter out the snapshot
      const filtered = prevSnapshots.filter(s => s.id !== id);
      console.log('✅ Filtered snapshots count:', filtered.length);
      console.log('✅ Deleted 1 snapshot, remaining:', filtered.map(s => s.date));
      
      // Safety check - make sure we didn't delete everything
      if (filtered.length === 0 && prevSnapshots.length > 1) {
        console.error('❌ ERROR: Filter would delete all snapshots! Aborting.');
        return prevSnapshots; // Return unchanged
      }
      
      return filtered;
    });
    
    // Also delete from cloud if user is logged in (after state update)
    if (deletedSnapshot && user) {
      await deleteSnapshotFromCloud(deletedSnapshot.date);
    }
  };

  const addCurrentSnapshot = () => {
    const today = new Date().toISOString().split('T')[0];
    const currentValue = metrics.totalValue;
    addSnapshot(today, currentValue);
  };

  const startEditSnapshot = (snapshot) => {
    setEditingSnapshot(snapshot.id);
    setNewSnapshot({
      date: snapshot.date,
      value: snapshot.value.toString()
    });
  };

  const updateSnapshot = () => {
    if (newSnapshot.date && newSnapshot.value) {
      setValueSnapshots(prevSnapshots => 
        sortSnapshotsByDate(prevSnapshots.map(s =>
          s.id === editingSnapshot
            ? { ...s, date: newSnapshot.date, value: parseFloat(newSnapshot.value) }
            : s
        ))
      );
      setEditingSnapshot(null);
      setNewSnapshot({ date: '', value: '' });
    }
  };

  const cancelEditSnapshot = () => {
    setEditingSnapshot(null);
    setNewSnapshot({ date: '', value: '' });
  };
  
  // Watchlist functions
  const addWatchlistItem = () => {
    if (!newWatchlistItem.name || !newWatchlistItem.type) {
      alert('Please enter at least name and type');
      return;
    }
    
    const item = {
      id: Date.now(),
      symbol: newWatchlistItem.symbol ? newWatchlistItem.symbol.toUpperCase() : '',
      name: newWatchlistItem.name,
      type: newWatchlistItem.type,
      subType: newWatchlistItem.subType || '',
      tags: newWatchlistItem.tags || [],
      currentPrice: 0,
      change24h: 0
    };
    
    setWatchlist([...watchlist, item]);
    setNewWatchlistItem({ symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: [] });
  };
  
  const startEditWatchlistItem = (item) => {
    setEditingWatchlistItem(item.id);
  };
  
  const saveWatchlistItem = (itemId) => {
    setEditingWatchlistItem(null);
  };
  
  const cancelWatchlistEdit = () => {
    setEditingWatchlistItem(null);
  };
  
  const updateWatchlistItem = (id, field, value) => {
    setWatchlist(displayWatchlist.map(item => 
      item.id === id ? { ...item, [field]: value } : item
    ));
  };
  
  const deleteWatchlistItem = (id) => {
    if (confirm('Remove this item from watchlist?')) {
      setWatchlist(displayWatchlist.filter(item => item.id !== id));
      setWatchlistPriceData(prev => {
        const newData = {...prev};
        delete newData[displayWatchlist.find(i => i.id === id)?.symbol];
        return newData;
      });
    }
  };
  
  const fetchWatchlistPrices = async () => {
    if (displayWatchlist.length === 0) {
      alert('No items in watchlist');
      return;
    }
    
    setLoadingWatchlistPrices(true);
    const priceUpdates = {};
    
    console.log('🔄 Fetching prices for', watchlist.length, 'watchlist items');
    
    const fetchPromises = displayWatchlist.map(async (item) => {
      if (!item.symbol) return;
      
      try {
        const [baseSymbol, exchange] = item.symbol.split('.');
        console.log(`📊 Fetching price for watchlist item ${item.symbol}`);
        
        // Use same logic as positions price fetching
        if (exchange === 'CRYPTO' || item.type === 'crypto') {
          const symbolMap = {
            'BTC': 'bitcoin', 'ETH': 'ethereum', 'BNB': 'binancecoin',
            'SOL': 'solana', 'XRP': 'ripple', 'ADA': 'cardano', 'DOGE': 'dogecoin',
          };
          const coinId = symbolMap[baseSymbol] || baseSymbol.toLowerCase();
          const response = await fetch(
            `https://api.coingecko.com/api/v3/simple/price?ids=${coinId}&vs_currencies=usd&include_24hr_change=true`
          );
          if (response.ok) {
            const data = await response.json();
            if (data[coinId]) {
              const priceUpdate = {
                currentPrice: data[coinId].usd,
                currency: 'USD',
                change24h: data[coinId].usd_24h_change || 0
              };
              priceUpdates[item.symbol] = priceUpdate;
              setWatchlistPriceData(prev => ({ ...prev, [item.symbol]: priceUpdate }));
            }
          }
        } else if (exchange === 'DE' || exchange === 'MI') {
          const yahooSymbol = `${baseSymbol}.${exchange}`;
          const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${yahooSymbol}`;
          const corsProxy = CORS_PROXY;
          const response = await fetch(corsProxy + encodeURIComponent(yahooUrl));
          if (response.ok) {
            const yahooData = await response.json();
            if (yahooData.chart?.result?.[0]) {
              const quote = yahooData.chart.result[0].meta;
              if (quote?.regularMarketPrice) {
                const priceEUR = quote.regularMarketPrice;
                const prevCloseEUR = quote.chartPreviousClose;
                const priceUpdate = {
                  currentPrice: priceEUR,
                  currency: (readYahooMeta(quote) || {}).currency || 'EUR',
                  change24h: prevCloseEUR ? ((priceEUR - prevCloseEUR) / prevCloseEUR * 100) : 0
                };
                priceUpdates[item.symbol] = priceUpdate;
                setWatchlistPriceData(prev => ({ ...prev, [item.symbol]: priceUpdate }));
              }
            }
          }
        } else if (exchange === 'PL') {
          const yahooSymbol = `${baseSymbol}.WA`;
          const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${yahooSymbol}`;
          const corsProxy = CORS_PROXY;
          const response = await fetch(corsProxy + encodeURIComponent(yahooUrl));
          if (response.ok) {
            const yahooData = await response.json();
            if (yahooData.chart?.result?.[0]) {
              const quote = yahooData.chart.result[0].meta;
              if (quote?.regularMarketPrice) {
                const pricePLN = quote.regularMarketPrice;
                const prevClosePLN = quote.chartPreviousClose;
                const priceUpdate = {
                  currentPrice: pricePLN,
                  currency: 'PLN',
                  change24h: prevClosePLN ? ((pricePLN - prevClosePLN) / prevClosePLN * 100) : 0
                };
                priceUpdates[item.symbol] = priceUpdate;
                setWatchlistPriceData(prev => ({ ...prev, [item.symbol]: priceUpdate }));
              }
            }
          }
        } else if (exchange === 'UK' || exchange === 'L') {
          const yahooSymbol = `${baseSymbol}.L`;
          const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${yahooSymbol}`;
          const corsProxy = CORS_PROXY;
          const response = await fetch(corsProxy + encodeURIComponent(yahooUrl));
          if (response.ok) {
            const yahooData = await response.json();
            if (yahooData.chart?.result?.[0]) {
              const quote = yahooData.chart.result[0].meta;
              const q = readYahooMeta(quote);
              if (q) {
                // London quotes can be in pence (GBp): readYahooMeta converts them to pounds
                const priceUpdate = {
                  currentPrice: q.price,
                  currency: q.currency || 'GBP',
                  change24h: q.prevClose ? ((q.price - q.prevClose) / q.prevClose * 100) : 0
                };
                priceUpdates[item.symbol] = priceUpdate;
                setWatchlistPriceData(prev => ({ ...prev, [item.symbol]: priceUpdate }));
              }
            }
          }
        } else {
          // US stocks - Finnhub
          if (!apiKeys.finnhub) {
            console.warn(`⚠️ Finnhub API key not configured, skipping ${item.symbol}`);
            return; // Skip this watchlist item
          }
          
          const apiKey = apiKeys.finnhub;
          const response = await fetch(
            `https://finnhub.io/api/v1/quote?symbol=${baseSymbol}&token=${apiKey}`
          );
          if (response.ok) {
            const data = await response.json();
            if (data.c && data.c > 0) {
              const priceUpdate = {
                currentPrice: data.c,
                currency: 'USD',
                change24h: data.pc ? ((data.c - data.pc) / data.pc * 100) : (data.dp || 0)
              };
              priceUpdates[item.symbol] = priceUpdate;
              setWatchlistPriceData(prev => ({ ...prev, [item.symbol]: priceUpdate }));
            }
          }
        }
      } catch (error) {
        console.error(`Error fetching price for ${item.symbol}:`, error);
      }
    });
    
    await Promise.all(fetchPromises);
    
    // Update watchlist items with new prices
    setWatchlist(prevWatchlist =>
      prevWatchlist.map(item => {
        const newPriceInfo = priceUpdates[item.symbol];
        if (newPriceInfo) {
          return {
            ...item,
            currentPrice: newPriceInfo.currentPrice,
            change24h: newPriceInfo.change24h,
            currency: newPriceInfo.currency || item.currency
          };
        }
        return item;
      })
    );
    
    setLoadingWatchlistPrices(false);
    console.log('✅ Watchlist prices updated');
  };

  const fetchRatiosData = async () => {
    setLoadingRatios(true);
    
    try {
      console.log('📊 Fetching ratios market data...');
      
      const corsProxy = CORS_PROXY;
      
      // 1. Fetch Gold price (GC=F)
      console.log('🥇 Fetching Gold price...');
      const goldUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1m';
      const goldResponse = await fetch(corsProxy + encodeURIComponent(goldUrl));
      const goldData = await goldResponse.json();
      const goldPrice = goldData.chart?.result?.[0]?.meta?.regularMarketPrice;
      
      if (!goldPrice) {
        throw new Error('Failed to fetch Gold price');
      }
      console.log('✅ Gold price:', goldPrice);
      
      // 2. Fetch Silver price (SI=F)
      console.log('🥈 Fetching Silver price...');
      const silverUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/SI=F?interval=1m';
      const silverResponse = await fetch(corsProxy + encodeURIComponent(silverUrl));
      const silverData = await silverResponse.json();
      const silverPrice = silverData.chart?.result?.[0]?.meta?.regularMarketPrice;
      
      if (!silverPrice) {
        throw new Error('Failed to fetch Silver price');
      }
      console.log('✅ Silver price:', silverPrice);
      
      // 3. Fetch Dow Jones index (^DJI)
      console.log('📈 Fetching Dow Jones index...');
      const dowUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/^DJI?interval=1m';
      const dowResponse = await fetch(corsProxy + encodeURIComponent(dowUrl));
      const dowData = await dowResponse.json();
      const dowPrice = dowData.chart?.result?.[0]?.meta?.regularMarketPrice;
      
      if (!dowPrice) {
        throw new Error('Failed to fetch Dow Jones index');
      }
      console.log('✅ Dow Jones:', dowPrice);
      
      // Calculate ratios
      const goldSilverRatio = goldPrice / silverPrice;
      const dowGoldRatio = dowPrice / goldPrice;
      
      console.log('📊 Gold:Silver ratio:', goldSilverRatio.toFixed(2));
      console.log('📊 Dow:Gold ratio:', dowGoldRatio.toFixed(2));
      
      // Update state
      setRatiosData({
        goldPrice,
        silverPrice,
        dowPrice,
        goldSilverRatio,
        dowGoldRatio,
        lastUpdated: new Date().toISOString()
      });
      
      console.log('✅ Ratios data updated');
      
    } catch (error) {
      console.error('❌ Error fetching ratios:', error);
      alert(`Failed to fetch market ratios: ${error.message}`);
    } finally {
      setLoadingRatios(false);
    }
  };

  const fetchFuturesPrices = async () => {
    setLoadingFutures(true);
    
    try {
      console.log('📊 Fetching Gold and Silver futures prices...');
      
      const corsProxy = CORS_PROXY;
      
      // 1. Fetch Gold futures (GC=F)
      console.log('🥇 Fetching Gold futures...');
      const goldUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1m';
      const goldResponse = await fetch(corsProxy + encodeURIComponent(goldUrl));
      const goldData = await goldResponse.json();
      const goldPrice = goldData.chart?.result?.[0]?.meta?.regularMarketPrice;
      const goldPrevClose = goldData.chart?.result?.[0]?.meta?.chartPreviousClose || goldData.chart?.result?.[0]?.meta?.previousClose;
      
      if (!goldPrice) {
        throw new Error('Failed to fetch Gold futures price');
      }
      
      const goldChange = goldPrevClose ? ((goldPrice - goldPrevClose) / goldPrevClose * 100) : 0;
      console.log('✅ Gold futures:', goldPrice, `(${goldChange >= 0 ? '+' : ''}${goldChange.toFixed(2)}%)`);
      
      // 2. Fetch Silver futures (SI=F)
      console.log('🥈 Fetching Silver futures...');
      const silverUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/SI=F?interval=1m';
      const silverResponse = await fetch(corsProxy + encodeURIComponent(silverUrl));
      const silverData = await silverResponse.json();
      const silverPrice = silverData.chart?.result?.[0]?.meta?.regularMarketPrice;
      const silverPrevClose = silverData.chart?.result?.[0]?.meta?.chartPreviousClose || silverData.chart?.result?.[0]?.meta?.previousClose;
      
      if (!silverPrice) {
        throw new Error('Failed to fetch Silver futures price');
      }
      
      const silverChange = silverPrevClose ? ((silverPrice - silverPrevClose) / silverPrevClose * 100) : 0;
      console.log('✅ Silver futures:', silverPrice, `(${silverChange >= 0 ? '+' : ''}${silverChange.toFixed(2)}%)`);
      
      // Update state
      setFuturesPrices({
        gold: goldPrice,
        silver: silverPrice,
        goldChange: goldChange,
        silverChange: silverChange,
        lastUpdated: new Date().toISOString()
      });
      
      console.log('✅ Futures prices updated');
      
    } catch (error) {
      console.error('❌ Error fetching futures:', error);
      alert(`Failed to fetch futures prices: ${error.message}`);
    } finally {
      setLoadingFutures(false);
    }
  };

  const fetchOtherQuotes = async () => {
    setLoadingOther(true);
    try {
      const results = await Promise.all(OTHER_INSTRUMENTS.map(async (inst) => {
        try {
          const url = `https://query1.finance.yahoo.com/v8/finance/chart/${inst.symbol}?interval=1m`;
          const response = await fetch(CORS_PROXY + encodeURIComponent(url));
          const data = await response.json();
          const q = readYahooMeta(data.chart?.result?.[0]?.meta);
          if (!q) throw new Error('no price in response');
          const scale = inst.scaleIfAbove && q.price > inst.scaleIfAbove ? 10 : 1;
          const price = q.price / scale;
          const prevClose = q.prevClose ? q.prevClose / scale : null;
          return [inst.symbol, {
            price,
            prevClose,
            change24h: prevClose ? ((price - prevClose) / prevClose * 100) : null,
            // yields: change in basis points (1 bp = 0.01 percentage point)
            changeBp: inst.kind === 'yield' && prevClose != null ? (price - prevClose) * 100 : null,
            updatedAt: new Date().toISOString()
          }];
        } catch (err) {
          console.warn(`⚠️ Could not fetch ${inst.symbol}:`, err.message);
          return null;
        }
      }));
      const fresh = Object.fromEntries(results.filter(Boolean));
      if (Object.keys(fresh).length > 0) {
        setOtherQuotes(prev => {
          const next = { ...prev, ...fresh };
          try { localStorage.setItem('market_other_quotes', JSON.stringify(next)); } catch (e) {}
          return next;
        });
        console.log('✅ Market Board "Other" updated:', Object.keys(fresh).join(', '));
      }
    } finally {
      setLoadingOther(false);
    }
  };

  // Load the "Other" instruments when the Market Board opens, if the last values are over 10 minutes old
  React.useEffect(() => {
    if (activeTab !== 'market') return;
    const stale = OTHER_INSTRUMENTS.some(inst => {
      const q = otherQuotes[inst.symbol];
      return !q || !q.updatedAt || Date.now() - new Date(q.updatedAt).getTime() > 10 * 60 * 1000;
    });
    if (stale && !loadingOther) fetchOtherQuotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Sync Earnings to Calendar
  const syncEarningsToCalendar = (earnings) => {
    console.log('🔄 Syncing earnings to calendar...');
    
    let updatedCount = 0;
    let addedCount = 0;
    
    // Create a working copy of calendar items
    let updatedCalendarItems = [...calendarItems];
    
    earnings.forEach(earning => {
      // Only sync earnings that have all required data
      if (!earning.date || !earning.symbol || !earning.positionName) {
        return;
      }
      
      // Check if calendar item already exists for this symbol with type "Earning report"
      const existingIndex = updatedCalendarItems.findIndex(item => 
        item.symbol === earning.symbol && item.type === 'Earning report'
      );
      
      // Prepare calendar item
      const calendarItem = {
        type: 'Earning report',
        date: earning.date,
        symbol: earning.symbol,
        title: `Earnings from ${earning.positionName}`,
        remarks: earning.epsEstimate !== null && earning.epsEstimate !== undefined 
          ? `EPS estimate: $${earning.epsEstimate.toFixed(2)}` 
          : 'EPS estimate: N/A'
      };
      
      if (existingIndex >= 0) {
        // Update existing calendar item
        updatedCalendarItems[existingIndex] = {
          ...updatedCalendarItems[existingIndex],
          ...calendarItem
        };
        updatedCount++;
        console.log(`  ✏️ Updated: ${earning.symbol} - ${earning.positionName}`);
      } else {
        // Add new calendar item
        const newItem = {
          ...calendarItem,
          id: `earning_${earning.symbol}_${earning.date}`.replace(/[^a-zA-Z0-9_]/g, '_')
        };
        updatedCalendarItems.push(newItem);
        addedCount++;
        console.log(`  ➕ Added: ${earning.symbol} - ${earning.positionName}`);
      }
    });
    
    // Update calendar items state
    if (updatedCount > 0 || addedCount > 0) {
      setCalendarItems(updatedCalendarItems);
      console.log(`✅ Calendar sync complete: ${addedCount} added, ${updatedCount} updated`);
    } else {
      console.log('ℹ️ No calendar updates needed');
    }
  };

  // Sync Dividends to Calendar
  const syncDividendsToCalendar = (dividendDataToSync) => {
    console.log('🔄 Syncing dividends to calendar...');
    
    let updatedCount = 0;
    let addedCount = 0;
    
    // Create a working copy of calendar items
    let updatedCalendarItems = [...calendarItems];
    
    // Get upcoming dividends (next 90 days)
    const today = new Date();
    const next90Days = new Date();
    next90Days.setDate(today.getDate() + 90);
    
    // Collect upcoming dividends from provided dividend data
    Object.entries(dividendDataToSync).forEach(([symbol, data]) => {
      if (data.nextDividend) {
        const exDate = new Date(data.nextDividend.exDividendDate);
        
        // Only sync if within next 90 days
        if (exDate >= today && exDate <= next90Days) {
          // Find position to get company name
          const position = displayPositions.find(p => p.symbol === symbol);
          
          if (!position) {
            return; // Skip if no position found
          }
          
          // Calculate expected payout in PLN
          // Dividend amounts are in the stock's own currency
          const estimatedPayoutUSD = (data.nextDividend.amount || 0) * (position.quantity || 0);
          const estimatedPayoutPLN = toPLN(estimatedPayoutUSD, position);
          
          // Check if calendar item already exists for this symbol with type "Dividend"
          const existingIndex = updatedCalendarItems.findIndex(item => 
            item.symbol === symbol && item.type === 'Dividend'
          );
          
          // Prepare calendar item
          const calendarItem = {
            type: 'Dividend',
            date: data.nextDividend.exDividendDate,
            symbol: symbol,
            title: `Dividend from ${position.name}`,
            remarks: `Expected value: $${estimatedPayoutUSD.toFixed(2)} (${estimatedPayoutPLN.toFixed(2)} PLN)`
          };
          
          if (existingIndex >= 0) {
            // Update existing calendar item
            updatedCalendarItems[existingIndex] = {
              ...updatedCalendarItems[existingIndex],
              ...calendarItem
            };
            updatedCount++;
            console.log(`  ✏️ Updated: ${symbol} - ${position.name}`);
          } else {
            // Add new calendar item
            const newItem = {
              ...calendarItem,
              id: `dividend_${symbol}_${data.nextDividend.exDividendDate}`.replace(/[^a-zA-Z0-9_]/g, '_')
            };
            updatedCalendarItems.push(newItem);
            addedCount++;
            console.log(`  ➕ Added: ${symbol} - ${position.name}`);
          }
        }
      }
    });
    
    // Update calendar items state
    if (updatedCount > 0 || addedCount > 0) {
      setCalendarItems(updatedCalendarItems);
      console.log(`✅ Dividend calendar sync complete: ${addedCount} added, ${updatedCount} updated`);
    } else {
      console.log('ℹ️ No dividend calendar updates needed');
    }
  };

  // Fetch Earnings Calendar for user's positions
  const fetchEarningsCalendar = async () => {
    setLoadingEarnings(true);
    
    try {
      console.log('📅 Fetching earnings calendar (stock by stock)...');
      
      if (!apiKeys.finnhub) {
        console.warn('⚠️ Finnhub API key not configured');
        alert('❌ Finnhub API key not configured.\n\nPlease add your Finnhub API key in Settings to fetch earnings data.');
        setLoadingEarnings(false);
        return;
      }
      
      const finnhubApiKey = apiKeys.finnhub;
      
      // Helper function to strip exchange suffix from symbol
      // NVDA.US → NVDA, PKO.PL → PKO, ENEL.MI → ENEL, etc.
      const stripExchangeSuffix = (symbol) => {
        if (!symbol) return '';
        return symbol.split('.')[0];
      };
      
      // Calculate date range based on selected period
      // Period options:
      // - 30 days: from NOW to NOW + 30 days
      // - 60 days: from NOW to NOW + 60 days
      // - 120 days: from NOW to NOW + 120 days
      const today = new Date(); // Current date/time (NOW)
      const futureDate = new Date(today.getTime() + earningsPeriod * 24 * 60 * 60 * 1000); // NOW + X days
      
      const fromDate = today.toISOString().split('T')[0]; // Start: TODAY (YYYY-MM-DD)
      const toDate = futureDate.toISOString().split('T')[0]; // End: TODAY + period (YYYY-MM-DD)
      
      console.log(`📊 Date range: ${fromDate} to ${toDate} (${earningsPeriod} days from today)`);
      
      // Get all stock symbols from user's positions (filter out non-stocks)
      const positionSymbols = displayPositions
        .filter(pos => pos.type === 'Stocks (Poland)' || pos.type === 'Stocks (Global)' || pos.type === 'Stocks (PL)')
        .map(pos => {
          // Remove exchange suffix (.US, .PL, .UK, .DE, .MI, etc.)
          return stripExchangeSuffix(pos.symbol);
        })
        .filter(s => s.length > 0);
      
      // Get stock symbols from watchlist (filter out non-stocks)
      const watchlistSymbols = displayWatchlist
        .filter(item => item.type === 'Stocks (Poland)' || item.type === 'Stocks (Global)' || item.type === 'Stocks (PL)' || item.type === 'Stock')
        .map(item => {
          // Remove exchange suffix (.US, .PL, .UK, .DE, .MI, etc.)
          return stripExchangeSuffix(item.symbol);
        })
        .filter(s => s.length > 0);
      
      // Combine all symbols (positions + watchlist, remove duplicates)
      const allSymbols = [...new Set([...positionSymbols, ...watchlistSymbols])];
      
      console.log('👤 Position symbols:', positionSymbols);
      console.log('👀 Watchlist symbols:', watchlistSymbols);
      console.log(`📊 Querying ${allSymbols.length} symbols:`, allSymbols);
      
      if (allSymbols.length === 0) {
        console.log('⚠️ No stock symbols found in positions or watchlist');
        setEarningsData([]);
        setEarningsLastUpdated(new Date().toISOString());
        return;
      }
      
      // Fetch earnings for each symbol individually
      const allEarnings = [];
      let successCount = 0;
      let failCount = 0;
      
      for (const symbol of allSymbols) {
        try {
          console.log(`  🔍 Fetching earnings for ${symbol}...`);
          
          // Individual symbol query
          const url = `https://finnhub.io/api/v1/calendar/earnings?from=${fromDate}&to=${toDate}&symbol=${symbol}&token=${finnhubApiKey}`;
          const response = await fetch(url);
          
          if (!response.ok) {
            console.warn(`  ⚠️ Failed to fetch ${symbol}: HTTP ${response.status}`);
            failCount++;
            continue;
          }
          
          const data = await response.json();
          
          // Check if we got earnings data
          if (data.earningsCalendar && data.earningsCalendar.length > 0) {
            console.log(`  ✅ ${symbol}: Found ${data.earningsCalendar.length} earnings`);
            allEarnings.push(...data.earningsCalendar);
            successCount++;
          } else {
            console.log(`  ℹ️ ${symbol}: No earnings in this period`);
            successCount++;
          }
          
          // Small delay to avoid rate limiting (60 calls/min = ~1 per second)
          await new Promise(resolve => setTimeout(resolve, 100));
          
        } catch (error) {
          console.error(`  ❌ Error fetching ${symbol}:`, error);
          failCount++;
        }
      }
      
      console.log(`\n📊 Fetch summary:`);
      console.log(`   - Total symbols queried: ${allSymbols.length}`);
      console.log(`   - Successful: ${successCount}`);
      console.log(`   - Failed: ${failCount}`);
      console.log(`   - Total earnings found: ${allEarnings.length}`);
      
      if (allEarnings.length === 0) {
        console.log('⚠️ No earnings data found for any symbols');
        setEarningsData([]);
        setEarningsLastUpdated(new Date().toISOString());
        return;
      }
      
      // Sort by date
      allEarnings.sort((a, b) => new Date(a.date) - new Date(b.date));
      
      // Enhance with position/watchlist data
      const enhancedEarnings = allEarnings.map(earning => {
        // Check if this is a position
        const position = displayPositions.find(pos => 
          stripExchangeSuffix(pos.symbol) === earning.symbol
        );
        
        // Check if this is a watchlist item
        const watchlistItem = displayWatchlist.find(item => 
          stripExchangeSuffix(item.symbol) === earning.symbol
        );
        
        const isPosition = !!position;
        const isWatchlist = !!watchlistItem && !position; // Only mark as watchlist if NOT a position
        
        return {
          ...earning,
          isPosition,
          isWatchlist,
          positionName: position?.name || watchlistItem?.name || earning.symbol,
          positionType: position?.type || watchlistItem?.type || 'Stock',
          positionSubType: position?.subType || watchlistItem?.subType,
          currentPrice: position?.currentPrice || watchlistItem?.currentPrice,
          quantity: position?.quantity || null,
          totalValue: position ? position.quantity * position.currentPrice : null,
          valueCurrency: position ? getCurrency(position) : 'USD'
        };
      });
      
      setEarningsData(enhancedEarnings);
      setEarningsLastUpdated(new Date().toISOString());
      
      console.log('✅ Earnings calendar updated');
      console.log(`   - Positions: ${enhancedEarnings.filter(e => e.isPosition).length}`);
      console.log(`   - Watchlist: ${enhancedEarnings.filter(e => e.isWatchlist).length}`);
      
      // Sync earnings to calendar
      syncEarningsToCalendar(enhancedEarnings);
      
    } catch (error) {
      console.error('❌ Error fetching earnings:', error);
      alert(`Failed to fetch earnings calendar: ${error.message}`);
    } finally {
      setLoadingEarnings(false);
    }
  };

  // AI Assistant - Build Portfolio Context
  const buildPortfolioContext = () => {
    console.log('🔍 Building portfolio context...');
    console.log('📊 Data availability check:');
    console.log('  - displayPositions:', displayPositions?.length || 0, 'positions');
    console.log('  - valueSnapshots:', valueSnapshots?.length || 0, 'snapshots');
    console.log('  - displayWatchlist:', displayWatchlist?.length || 0, 'items');
    console.log('  - calendarItems:', calendarItems?.length || 0, 'items');
    console.log('  - metrics:', metrics ? 'available' : 'missing');
    console.log('  - assetAllocation:', assetAllocation?.length || 0, 'types');
    console.log('  - displayPriceData:', Object.keys(displayPriceData || {}).length, 'prices');
    
    // Calculate top performers
    const positionsWithPriceData = displayPositions
      .filter(pos => {
        const priceInfo = displayPriceData[pos.symbol];
        return priceInfo && priceInfo.change24h !== undefined && !isValueOnly(pos);
      })
      .map(pos => ({
        symbol: pos.symbol,
        name: pos.name,
        type: pos.type,
        subType: pos.subType,
        quantity: pos.quantity,
        averagePrice: pos.averagePrice,
        currentPrice: pos.currentPrice,
        totalValue: pos.quantity * pos.currentPrice,
        currency: getCurrency(pos),
        change24h: displayPriceData[pos.symbol].change24h,
        change24hPrice: displayPriceData[pos.symbol].change24hPrice || 0,
        tags: pos.tags,
        isPLN: getCurrency(pos) === 'PLN'
      }));
    
    const topPerformers = [...positionsWithPriceData]
      .sort((a, b) => b.change24h - a.change24h)
      .slice(0, 5);
      
    const underperformers = [...positionsWithPriceData]
      .sort((a, b) => a.change24h - b.change24h)
      .slice(0, 5);
    
    // Calculate precious metals breakdown
    const preciousMetalsPositions = displayPositions.filter(pos => 
      pos.type === 'Precious Metals'
    );
    
    const preciousMetalsBreakdown = preciousMetalsPositions.map(pos => ({
      metal: pos.subType || pos.name,
      quantity: pos.quantity,
      averagePrice: pos.averagePrice,
      currentPrice: pos.currentPrice,
      totalValue: pos.quantity * pos.currentPrice,
      currency: getCurrency(pos),
      change24h: displayPriceData[pos.symbol]?.change24h || 0
    }));
    
    // Calculate upcoming dividends
    const upcomingDividends = displayPositions
      .filter(pos => pos.nextDividendDate && pos.dividendPerShare)
      .map(pos => ({
        symbol: pos.symbol,
        name: pos.name,
        nextDate: pos.nextDividendDate,
        amountPerShare: pos.dividendPerShare,
        quantity: pos.quantity,
        totalExpected: pos.quantity * pos.dividendPerShare,
        currency: pos.currency
      }))
      .sort((a, b) => new Date(a.nextDate) - new Date(b.nextDate))
      .slice(0, 4);
    
    // Value Tracker - complete history with insights
    const sortedSnapshots = [...valueSnapshots].sort((a, b) => new Date(a.date) - new Date(b.date));
    const valueHistory = sortedSnapshots.map((s, idx, arr) => {
      const prevSnapshot = idx > 0 ? arr[idx - 1] : null;
      const changeFromPrev = prevSnapshot ? s.value - prevSnapshot.value : 0;
      const changePctFromPrev = prevSnapshot ? ((s.value - prevSnapshot.value) / prevSnapshot.value * 100) : 0;
      
      return {
        date: s.date,
        value: s.value,
        changeFromPrevious: changeFromPrev,
        changePercentFromPrevious: changePctFromPrev
      };
    });
    
    // Calculate additional metrics
    const allTimeHigh = sortedSnapshots.length > 0 
      ? Math.max(...sortedSnapshots.map(s => s.value))
      : null;
      
    const allTimeLow = sortedSnapshots.length > 0
      ? Math.min(...sortedSnapshots.map(s => s.value))
      : null;
    
    // CAGR calculation with more details
    let cagrDetails = null;
    if (valueSnapshots.length >= 2) {
      const oldest = sortedSnapshots[0];
      const newest = sortedSnapshots[sortedSnapshots.length - 1];
      const years = (new Date(newest.date) - new Date(oldest.date)) / (1000 * 60 * 60 * 24 * 365.25);
      
      if (years >= (30/365.25)) {
        const cagr = Math.pow(newest.value / oldest.value, 1 / years) - 1;
        const totalReturn = ((newest.value - oldest.value) / oldest.value * 100);
        
        cagrDetails = {
          cagr: (cagr * 100).toFixed(2),
          totalReturn: totalReturn.toFixed(2),
          years: years.toFixed(1),
          startDate: oldest.date,
          startValue: oldest.value,
          endDate: newest.date,
          endValue: newest.value,
          absoluteGain: newest.value - oldest.value
        };
      }
    }
    
    const context = {
      // Portfolio Summary
      portfolioValue: metrics.totalValue,
      portfolioChange24h: metrics.change24h,
      portfolioChange24hPercent: metrics.change24hPercent,
      usdToPlnRate: usdToPlnRate,
      fxSummary: [...new Set(displayPositions.map(p => getCurrency(p)))].filter(c => c !== 'PLN')
        .map(c => `1 ${c} = ${(fxRate(c) || 0).toFixed(4)} PLN`).join(', ') || 'all positions in PLN',
      
      // All Positions with complete data
      positions: displayPositions.map(pos => ({
        symbol: pos.symbol,
        name: pos.name,
        type: pos.type,
        subType: pos.subType,
        quantity: pos.quantity,
        averagePrice: pos.averagePrice,
        currentPrice: pos.currentPrice,
        totalValue: pos.quantity * pos.currentPrice,
        totalValuePLN: toPLN(pos.quantity * pos.currentPrice, pos),
        currency: getCurrency(pos),
        change24h: displayPriceData[pos.symbol]?.change24h || 0,
        change24hPrice: displayPriceData[pos.symbol]?.change24hPrice || 0,
        tags: pos.tags,
        // Dividend info if available
        dividendPerShare: pos.dividendPerShare || null,
        nextDividendDate: pos.nextDividendDate || null,
        // Cost basis
        costBasis: pos.quantity * pos.averagePrice,
        unrealizedGainLoss: (pos.quantity * pos.currentPrice) - (pos.quantity * pos.averagePrice),
        unrealizedGainLossPct: pos.averagePrice > 0 
          ? (((pos.quantity * pos.currentPrice) - (pos.quantity * pos.averagePrice)) / (pos.quantity * pos.averagePrice) * 100)
          : 0
      })),
      
      // Asset Allocation
      assetAllocation: assetAllocation.map(a => ({
        name: a.name,
        value: a.value,
        percentage: ((a.value / metrics.totalValue) * 100).toFixed(2),
        count: displayPositions.filter(p => p.type === a.name).length
      })),
      
      // Watchlist
      watchlist: displayWatchlist.map(item => ({
        symbol: item.symbol,
        name: item.name,
        type: item.type,
        subType: item.subType,
        currentPrice: displayWatchlistPriceData[item.symbol]?.currentPrice,
        change24h: displayWatchlistPriceData[item.symbol]?.change24h,
        change24hPrice: displayWatchlistPriceData[item.symbol]?.change24hPrice
      })),
      
      // Cockpit - Top Performers
      topPerformers: topPerformers.map(p => ({
        symbol: p.symbol,
        name: p.name,
        type: p.type,
        change24h: p.change24h,
        currentPrice: p.currentPrice,
        totalValue: p.totalValue,
        totalValuePLN: toPLN(p.totalValue, p.currency)
      })),
      
      // Cockpit - Underperformers
      underperformers: underperformers.map(p => ({
        symbol: p.symbol,
        name: p.name,
        type: p.type,
        change24h: p.change24h,
        currentPrice: p.currentPrice,
        totalValue: p.totalValue,
        totalValuePLN: toPLN(p.totalValue, p.currency)
      })),
      
      // Precious Metals Breakdown
      preciousMetalsBreakdown: preciousMetalsBreakdown,
      preciousMetalsTotalValue: preciousMetalsBreakdown.reduce((sum, m) => sum + m.totalValue, 0),
      
      // Upcoming Dividends
      upcomingDividends: upcomingDividends,
      totalExpectedDividends: upcomingDividends.reduce((sum, d) => sum + d.totalExpected, 0),
      
      // Value Tracker - Complete History
      valueHistory: valueHistory,
      totalSnapshots: valueSnapshots.length,
      allTimeHigh: allTimeHigh,
      allTimeLow: allTimeLow,
      currentVsAllTimeHigh: allTimeHigh ? ((metrics.totalValue - allTimeHigh) / allTimeHigh * 100) : null,
      currentVsAllTimeLow: allTimeLow ? ((metrics.totalValue - allTimeLow) / allTimeLow * 100) : null,
      
      // CAGR and Performance
      cagr: cagrDetails,
      
      // Futures Prices
      futuresPrices: futuresPrices.gold ? {
        gold: futuresPrices.gold,
        goldChange: futuresPrices.goldChange,
        silver: futuresPrices.silver,
        silverChange: futuresPrices.silverChange,
        lastUpdated: futuresPrices.lastUpdated
      } : null,
      
      // Calendar Items
      calendarItems: calendarItems.map(item => ({
        id: item.id,
        type: item.type,
        date: item.date,
        title: item.title,
        symbol: item.symbol || null,
        remarks: item.remarks || null
      })),
      upcomingCalendarItems: (() => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return calendarItems
          .filter(item => {
            const itemDate = new Date(item.date);
            itemDate.setHours(0, 0, 0, 0);
            return itemDate >= today;
          })
          .sort((a, b) => new Date(a.date) - new Date(b.date))
          .slice(0, 10)
          .map(item => ({
            id: item.id,
            type: item.type,
            date: item.date,
            title: item.title,
            symbol: item.symbol || null,
            remarks: item.remarks || null,
            daysUntil: Math.floor((new Date(item.date) - today) / (1000 * 60 * 60 * 24))
          }));
      })(),
      totalCalendarItems: calendarItems.length,
      
      // Additional Portfolio Metrics
      totalPositions: displayPositions.length,
      totalAssetTypes: assetAllocation.length,
      averagePositionSize: metrics.totalValue / displayPositions.length,
      largestPosition: displayPositions.length > 0 
        ? Math.max(...displayPositions.map(p => p.quantity * p.currentPrice))
        : 0,
      smallestPosition: displayPositions.length > 0
        ? Math.min(...displayPositions.map(p => p.quantity * p.currentPrice))
        : 0
    };
    
    return context;
  };

  // AI Assistant - Function Handlers
  // AI Assistant - Function Handlers
  
  // Helper: Strip exchange suffix from symbol (e.g., NVDA.US → NVDA)
  const stripExchangeSuffix = (symbol) => {
    if (!symbol) return '';
    return symbol.split('.')[0];
  };

  const handleGetPrices = async (symbols) => {
    const corsProxy = CORS_PROXY;
    const results = {};
    
    for (const symbol of symbols) {
      try {
        // Yahoo Finance: use symbol as-is (handles both AAPL and AAPL.US)
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d`;
        const response = await fetch(corsProxy + encodeURIComponent(url));
        const data = await response.json();
        const price = data.chart?.result?.[0]?.meta?.regularMarketPrice;
        const prevClose = data.chart?.result?.[0]?.meta?.chartPreviousClose;
        const change = prevClose ? ((price - prevClose) / prevClose * 100) : 0;
        
        results[symbol] = {
          price: price,
          change24h: change,
          currency: data.chart?.result?.[0]?.meta?.currency || 'USD'
        };
      } catch (error) {
        results[symbol] = { error: error.message };
      }
    }
    
    return results;
  };

  const handleGetNews = async (symbol) => {
    try {
      // Strip exchange suffix for Finnhub (e.g., NVDA.US → NVDA)
      const cleanSymbol = stripExchangeSuffix(symbol);
      
      if (!apiKeys.finnhub) {
        return { error: 'Finnhub API key not configured. Please add it in Settings.' };
      }
      
      const toDate = new Date();
      const fromDate = new Date();
      fromDate.setDate(fromDate.getDate() - 7);
      
      const url = `https://finnhub.io/api/v1/company-news?symbol=${cleanSymbol}&from=${fromDate.toISOString().split('T')[0]}&to=${toDate.toISOString().split('T')[0]}&token=${apiKeys.finnhub}`;
      const response = await fetch(url);
      const data = await response.json();
      
      const articles = data.slice(0, 5).map(article => ({
        headline: article.headline,
        summary: article.summary,
        source: article.source,
        url: article.url,
        datetime: new Date(article.datetime * 1000).toISOString()
      }));
      
      return { articles }; // Wrap array in object
    } catch (error) {
      return { error: error.message };
    }
  };

  const handleGetCompanyProfile = async (symbol) => {
    try {
      // Strip exchange suffix for Finnhub (e.g., NVDA.US → NVDA)
      const cleanSymbol = stripExchangeSuffix(symbol);
      
      if (!apiKeys.finnhub) {
        return { error: 'Finnhub API key not configured. Please add it in Settings.' };
      }
      
      const url = `https://finnhub.io/api/v1/stock/profile2?symbol=${cleanSymbol}&token=${apiKeys.finnhub}`;
      const response = await fetch(url);
      const data = await response.json();
      
      return {
        name: data.name,
        ticker: data.ticker,
        exchange: data.exchange,
        country: data.country,
        currency: data.currency,
        marketCap: data.marketCapitalization,
        industry: data.finnhubIndustry,
        weburl: data.weburl,
        logo: data.logo
      };
    } catch (error) {
      return { error: error.message };
    }
  };

  const handleGetFundamentals = async (symbol) => {
    try {
      // Strip exchange suffix for Finnhub (e.g., NVDA.US → NVDA)
      const cleanSymbol = stripExchangeSuffix(symbol);
      
      if (!apiKeys.finnhub) {
        return { error: 'Finnhub API key not configured. Please add it in Settings.' };
      }
      
      const url = `https://finnhub.io/api/v1/stock/metric?symbol=${cleanSymbol}&metric=all&token=${apiKeys.finnhub}`;
      const response = await fetch(url);
      const data = await response.json();
      
      const metrics = data.metric || {};
      return {
        peRatio: metrics.peBasicExclExtraTTM,
        pbRatio: metrics.pbQuarterly,
        psRatio: metrics.psTTM,
        epsTTM: metrics.epsBasicExclExtraItemsTTM,
        dividendYield: metrics.dividendYieldIndicatedAnnual,
        beta: metrics.beta,
        week52High: metrics['52WeekHigh'],
        week52Low: metrics['52WeekLow'],
        marketCap: metrics.marketCapitalization,
        roe: metrics.roeTTM,
        roa: metrics.roaTTM
      };
    } catch (error) {
      return { error: error.message };
    }
  };

  const handleGetRecommendations = async (symbol) => {
    try {
      // Strip exchange suffix for Finnhub (e.g., NVDA.US → NVDA)
      const cleanSymbol = stripExchangeSuffix(symbol);
      
      if (!apiKeys.finnhub) {
        return { error: 'Finnhub API key not configured. Please add it in Settings.' };
      }
      
      const url = `https://finnhub.io/api/v1/stock/recommendation?symbol=${cleanSymbol}&token=${apiKeys.finnhub}`;
      const response = await fetch(url);
      const data = await response.json();
      
      // Return last 6 periods of recommendation data
      const recommendations = data.slice(0, 6).map(rec => ({
        period: rec.period,
        strongBuy: rec.strongBuy,
        buy: rec.buy,
        hold: rec.hold,
        sell: rec.sell,
        strongSell: rec.strongSell
      }));
      
      return { recommendations }; // Wrap array in object
    } catch (error) {
      return { error: error.message };
    }
  };

  const handleGetHistoricalPrices = async (symbol, period = '1mo') => {
    const corsProxy = CORS_PROXY;
    
    try {
      // Yahoo Finance: use symbol as-is (handles both AAPL and AAPL.US)
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=${period}`;
      const response = await fetch(corsProxy + encodeURIComponent(url));
      const data = await response.json();
      
      const timestamps = data.chart?.result?.[0]?.timestamp || [];
      const prices = data.chart?.result?.[0]?.indicators?.quote?.[0]?.close || [];
      
      const history = timestamps.map((ts, idx) => ({
        date: new Date(ts * 1000).toISOString().split('T')[0],
        price: prices[idx]
      })).filter(item => item.price !== null);
      
      return { history }; // Wrap array in object
    } catch (error) {
      return { error: error.message };
    }
  };

  // AI Assistant - Send Message to Gemini with Function Calling
  const sendMessageToGemini = async (userMessage, includePortfolioContext = false) => {
    setChatLoading(true);
    
    if (!apiKeys.gemini) {
      const errorMessage = {
        id: Date.now().toString(),
        role: 'assistant',
        content: '⚠️ Gemini API key not configured. Please add your API key in Settings to use the AI Assistant.',
        timestamp: new Date()
      };
      
      setChatMessages(prev => [...prev, errorMessage]);
      localStorage.setItem('chatMessages', JSON.stringify([...chatMessages, errorMessage]));
      setChatLoading(false);
      return;
    }
    
    const GEMINI_API_KEY = apiKeys.gemini;
    const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`;
    
    try {
      // Build conversation history
      const conversationHistory = chatMessages.map(msg => ({
        role: msg.role === 'user' ? 'user' : 'model',
        parts: [{ text: msg.content }]
      }));
      
      // Add current user message with optional portfolio context
      let userMessageText = userMessage;
      if (includePortfolioContext) {
        console.log('📊 Including portfolio context in request');
        const context = buildPortfolioContext();
        console.log('✅ Context built successfully');
        console.log('📈 Context summary:', {
          positions: context.positions?.length,
          snapshots: context.valueHistory?.length,
          topPerformers: context.topPerformers?.length,
          underperformers: context.underperformers?.length,
          watchlist: context.watchlist?.length,
          calendarItems: context.calendarItems?.length,
          upcomingCalendarItems: context.upcomingCalendarItems?.length,
          cagr: context.cagr ? 'available' : 'not available',
          futuresPrices: context.futuresPrices ? 'available' : 'not available'
        });
        
        userMessageText = `[PORTFOLIO CONTEXT - Current Date: ${new Date().toISOString().split('T')[0]}]

═══════════════════════════════════════════════════════════════
PORTFOLIO SUMMARY
═══════════════════════════════════════════════════════════════
💰 Total Value: ${context.portfolioValue.toLocaleString('pl-PL', {minimumFractionDigits: 2})} PLN
📊 24h Change: ${context.portfolioChange24h >= 0 ? '+' : ''}${context.portfolioChange24h.toFixed(2)} PLN (${context.portfolioChange24hPercent >= 0 ? '+' : ''}${context.portfolioChange24hPercent.toFixed(2)}%)
💱 Exchange Rates: ${context.fxSummary}
📈 Total Positions: ${context.totalPositions} | Asset Types: ${context.totalAssetTypes}

${context.cagr ? `PERFORMANCE METRICS:
🎯 CAGR: ${context.cagr.cagr}% over ${context.cagr.years} years
📈 Total Return: ${context.cagr.totalReturn}%
💵 Absolute Gain: ${context.cagr.absoluteGain.toLocaleString('pl-PL', {minimumFractionDigits: 2})} PLN
📅 Period: ${context.cagr.startDate} to ${context.cagr.endDate}
💰 Start Value: ${context.cagr.startValue.toLocaleString('pl-PL', {minimumFractionDigits: 2})} PLN
💰 Current Value: ${context.cagr.endValue.toLocaleString('pl-PL', {minimumFractionDigits: 2})} PLN

` : ''}${context.allTimeHigh ? `ALL-TIME METRICS:
🔝 All-Time High: ${context.allTimeHigh.toLocaleString('pl-PL', {minimumFractionDigits: 2})} PLN (${context.currentVsAllTimeHigh >= 0 ? '+' : ''}${context.currentVsAllTimeHigh.toFixed(2)}% from current)
📉 All-Time Low: ${context.allTimeLow.toLocaleString('pl-PL', {minimumFractionDigits: 2})} PLN (${context.currentVsAllTimeLow >= 0 ? '+' : ''}${context.currentVsAllTimeLow.toFixed(2)}% from current)

` : ''}═══════════════════════════════════════════════════════════════
POSITIONS (${context.positions.length} holdings)
═══════════════════════════════════════════════════════════════
${context.positions.map(p => `📍 ${p.symbol} - ${p.name}
   Type: ${p.type}${p.subType ? ` (${p.subType})` : ''}
   Quantity: ${p.quantity} units @ ${p.currentPrice.toFixed(2)} ${p.currency}
   Total Value: ${p.totalValue.toFixed(2)} ${p.currency} (${p.totalValuePLN.toFixed(2)} PLN)
   Cost Basis: ${p.costBasis.toFixed(2)} ${p.currency}
   P&L: ${p.unrealizedGainLoss >= 0 ? '+' : ''}${p.unrealizedGainLoss.toFixed(2)} ${p.currency} (${p.unrealizedGainLossPct >= 0 ? '+' : ''}${p.unrealizedGainLossPct.toFixed(2)}%)
   24h Change: ${p.change24h >= 0 ? '+' : ''}${p.change24h.toFixed(2)}%${p.change24hPrice ? ` (${p.change24hPrice >= 0 ? '+' : ''}${p.change24hPrice.toFixed(2)} ${p.currency})` : ''}${p.dividendPerShare ? `\n   Dividend: ${p.dividendPerShare} ${p.currency}/share${p.nextDividendDate ? ` | Next: ${p.nextDividendDate}` : ''}` : ''}${p.tags && p.tags.length > 0 ? `\n   Tags: ${p.tags.join(', ')}` : ''}`).join('\n\n')}

═══════════════════════════════════════════════════════════════
ASSET ALLOCATION
═══════════════════════════════════════════════════════════════
${context.assetAllocation.map(a => `${a.name}: ${a.value.toLocaleString('pl-PL', {minimumFractionDigits: 2})} PLN (${a.percentage}%) - ${a.count} position${a.count !== 1 ? 's' : ''}`).join('\n')}

${context.topPerformers.length > 0 ? `═══════════════════════════════════════════════════════════════
TOP PERFORMERS (24h)
═══════════════════════════════════════════════════════════════
${context.topPerformers.map((p, i) => `${i+1}. ${p.symbol} (${p.name}): ${p.change24h >= 0 ? '+' : ''}${p.change24h.toFixed(2)}% | Value: ${p.totalValuePLN.toFixed(2)} PLN`).join('\n')}

` : ''}${context.underperformers.length > 0 ? `═══════════════════════════════════════════════════════════════
UNDERPERFORMERS (24h)
═══════════════════════════════════════════════════════════════
${context.underperformers.map((p, i) => `${i+1}. ${p.symbol} (${p.name}): ${p.change24h >= 0 ? '+' : ''}${p.change24h.toFixed(2)}% | Value: ${p.totalValuePLN.toFixed(2)} PLN`).join('\n')}

` : ''}${context.preciousMetalsBreakdown.length > 0 ? `═══════════════════════════════════════════════════════════════
PRECIOUS METALS BREAKDOWN
═══════════════════════════════════════════════════════════════
Total: ${context.preciousMetalsTotalValue.toFixed(2)} ${context.preciousMetalsBreakdown[0]?.currency || 'USD'}
${context.preciousMetalsBreakdown.map(m => `${m.metal}: ${m.quantity} oz @ ${m.currentPrice.toFixed(2)} ${m.currency}/oz = ${m.totalValue.toFixed(2)} ${m.currency} | 24h: ${m.change24h >= 0 ? '+' : ''}${m.change24h.toFixed(2)}%`).join('\n')}

` : ''}${context.upcomingDividends.length > 0 ? `═══════════════════════════════════════════════════════════════
UPCOMING DIVIDENDS
═══════════════════════════════════════════════════════════════
Total Expected: ${context.totalExpectedDividends.toFixed(2)} ${context.upcomingDividends[0]?.currency || 'USD'}
${context.upcomingDividends.map(d => `${d.symbol} (${d.name}): ${d.amountPerShare} ${d.currency}/share × ${d.quantity} = ${d.totalExpected.toFixed(2)} ${d.currency} | Date: ${d.nextDate}`).join('\n')}

` : ''}${context.watchlist.length > 0 ? `═══════════════════════════════════════════════════════════════
WATCHLIST (${context.watchlist.length} items)
═══════════════════════════════════════════════════════════════
${context.watchlist.map(w => `${w.symbol} (${w.name}) - ${w.type}${w.subType ? ` (${w.subType})` : ''}: ${w.currentPrice ? w.currentPrice.toFixed(2) + ' | 24h: ' + (w.change24h >= 0 ? '+' : '') + w.change24h.toFixed(2) + '%' : 'No price data'}`).join('\n')}

` : ''}${context.calendarItems && context.calendarItems.length > 0 ? `═══════════════════════════════════════════════════════════════
CALENDAR (${context.totalCalendarItems} items)
═══════════════════════════════════════════════════════════════
${context.upcomingCalendarItems.length > 0 ? `UPCOMING EVENTS (Next 10):
${context.upcomingCalendarItems.map(item => `📅 ${item.date} (${item.daysUntil === 0 ? 'TODAY' : item.daysUntil === 1 ? 'Tomorrow' : `in ${item.daysUntil} days`}) - ${item.type}: ${item.title}${item.symbol ? ` [${item.symbol}]` : ''}${item.remarks ? ` - Note: ${item.remarks}` : ''}`).join('\n')}
` : 'No upcoming events'}
ALL CALENDAR ITEMS:
${context.calendarItems.map(item => `${item.date} - ${item.type}: ${item.title}${item.symbol ? ` [${item.symbol}]` : ''}${item.remarks ? ` - ${item.remarks}` : ''}`).join('\n')}

` : ''}${context.valueHistory.length > 0 ? `═══════════════════════════════════════════════════════════════
VALUE TRACKER HISTORY (${context.totalSnapshots} snapshots)
═══════════════════════════════════════════════════════════════
Recent snapshots (last 10):
${context.valueHistory.slice(-10).map(h => `${h.date}: ${h.value.toLocaleString('pl-PL', {minimumFractionDigits: 2})} PLN${h.changeFromPrevious !== 0 ? ` (${h.changeFromPrevious >= 0 ? '+' : ''}${h.changeFromPrevious.toFixed(2)} PLN, ${h.changePercentFromPrevious >= 0 ? '+' : ''}${h.changePercentFromPrevious.toFixed(2)}%)` : ''}`).join('\n')}

` : ''}${context.futuresPrices ? `═══════════════════════════════════════════════════════════════
FUTURES PRICES (Reference)
═══════════════════════════════════════════════════════════════
Gold (GC=F): $${context.futuresPrices.gold.toFixed(2)} (${context.futuresPrices.goldChange >= 0 ? '+' : ''}${context.futuresPrices.goldChange.toFixed(2)}%)
Silver (SI=F): $${context.futuresPrices.silver.toFixed(2)} (${context.futuresPrices.silverChange >= 0 ? '+' : ''}${context.futuresPrices.silverChange.toFixed(2)}%)
Last Updated: ${new Date(context.futuresPrices.lastUpdated).toLocaleString()}

` : ''}═══════════════════════════════════════════════════════════════
USER QUESTION
═══════════════════════════════════════════════════════════════
${userMessage}`;

        console.log('📝 Context text length:', userMessageText.length, 'characters');
        console.log('📋 First 500 chars:', userMessageText.substring(0, 500));
      }
      
      conversationHistory.push({
        role: 'user',
        parts: [{ text: userMessageText }]
      });
      
      // Define available functions
      const tools = [{
        functionDeclarations: [
          {
            name: 'get_prices',
            description: 'Get current prices and 24h changes for stock symbols from Yahoo Finance',
            parameters: {
              type: 'object',
              properties: {
                symbols: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Array of stock symbols (e.g., ["AAPL", "GOOGL", "MSFT"])'
                }
              },
              required: ['symbols']
            }
          },
          {
            name: 'get_news',
            description: 'Get recent news articles for a stock symbol from Finnhub',
            parameters: {
              type: 'object',
              properties: {
                symbol: {
                  type: 'string',
                  description: 'Stock symbol (e.g., "AAPL")'
                }
              },
              required: ['symbol']
            }
          },
          {
            name: 'get_company_profile',
            description: 'Get company profile information including name, industry, market cap from Finnhub',
            parameters: {
              type: 'object',
              properties: {
                symbol: {
                  type: 'string',
                  description: 'Stock symbol (e.g., "AAPL")'
                }
              },
              required: ['symbol']
            }
          },
          {
            name: 'get_fundamentals',
            description: 'Get fundamental metrics like P/E ratio, dividend yield, ROE, beta from Finnhub',
            parameters: {
              type: 'object',
              properties: {
                symbol: {
                  type: 'string',
                  description: 'Stock symbol (e.g., "AAPL")'
                }
              },
              required: ['symbol']
            }
          },
          {
            name: 'get_recommendations',
            description: 'Get analyst recommendation trends (buy/hold/sell ratings over recent periods) from Finnhub',
            parameters: {
              type: 'object',
              properties: {
                symbol: {
                  type: 'string',
                  description: 'Stock symbol (e.g., "AAPL")'
                }
              },
              required: ['symbol']
            }
          },
          {
            name: 'get_historical_prices',
            description: 'Get historical price data from Yahoo Finance',
            parameters: {
              type: 'object',
              properties: {
                symbol: {
                  type: 'string',
                  description: 'Stock symbol (e.g., "AAPL")'
                },
                period: {
                  type: 'string',
                  description: 'Time period (e.g., "1mo", "3mo", "6mo", "1y", "5y")',
                  enum: ['1mo', '3mo', '6mo', '1y', '2y', '5y', '10y']
                }
              },
              required: ['symbol']
            }
          }
        ]
      }];
      
      // System instruction
      const systemInstruction = {
        parts: [{
          text: `You are an expert financial AI assistant helping with portfolio analysis and investment decisions.

CAPABILITIES:
- Analyze portfolio positions, allocation, and performance
- Fetch real-time stock prices via Yahoo Finance (use get_prices function)
- Get company news from Finnhub (use get_news function)
- Retrieve company profiles and fundamentals (use get_company_profile, get_fundamentals functions)
- Get analyst recommendation trends (use get_recommendations function)
- Access historical price data (use get_historical_prices function)

WHEN YOU RECEIVE PORTFOLIO CONTEXT:
The user's portfolio data will be provided as JSON with:
- positions: All holdings with symbols, quantities, current values, 24h changes
- portfolioValue: Total portfolio value in PLN
- assetAllocation: Breakdown by asset type (Stocks, Bonds, Precious Metals, etc.)
- watchlist: Symbols being tracked
- cagr: Compound Annual Growth Rate if available
- futuresPrices: Gold/Silver futures if loaded
- calendarItems: All calendar items (earnings reports, dividend dates, events)
- upcomingCalendarItems: Next 10 upcoming calendar items with days until each event

CALENDAR ITEM TYPES:
- "Dividend" - Dividend payment dates
- "Earning report" - Company earnings announcements
- "Event" - General financial events
- "Other" - Custom events

CALENDAR QUERY RECOGNITION:
When the user asks about any of these topics, ALWAYS check the calendar data in the portfolio context:
- "my calendar", "my schedule", "what's coming up", "upcoming events"
- "next week", "this week", "this month", "today", "tomorrow"
- "earnings", "earnings reports", "earnings dates", "when does [company] report"
- "dividend", "dividend dates", "when do I get paid", "dividend schedule"
- "events", "important dates", "what do I need to know"

For ANY calendar-related question, include relevant calendar items in your response even if the user didn't explicitly say "check my portfolio".

TODAY'S EVENTS REMINDER:
In your FIRST response of the conversation ONLY, if there are calendar items with daysUntil = 0 (today), add a gentle reminder at the END of your response with this format:

Also, please remember that today you got some events in calendar:
📅 TODAY'S EVENTS:
[List each event happening today with type, title, and symbol]

Do NOT repeat this reminder in subsequent responses within the same conversation.

Example:
User: "How's my portfolio doing?"
AI: "Your portfolio is performing well today, up 2.3%. The tech sector is driving gains with strong momentum...

Also, please remember that today you got some events in calendar:
📅 TODAY'S EVENTS:
- NVDA Q4 Earnings Report (Earning report)
- AAPL Dividend Payment (Dividend)"

ANALYSIS APPROACH:
1. When analyzing portfolios, consider:
   - Asset allocation and diversification
   - Risk exposure and concentration
   - Performance vs benchmarks
   - Sector/geography distribution
   - Growth vs value balance
   
2. Use function calling to get additional data when needed:
   - Current prices for comparison
   - Recent news for context
   - Fundamentals for valuation assessment
   - Historical trends for momentum analysis

3. Provide actionable insights:
   - Identify overweight/underweight positions
   - Suggest rebalancing opportunities
   - Flag high-risk concentrations
   - Recommend diversification strategies

RESPONSE STYLE:
- Be concise but thorough
- Use specific numbers and percentages
- Cite data sources when using functions
- Provide investment recommendations freely
- Explain reasoning clearly
- Format responses for readability
- In first response only: add today's events reminder at the end (if any events today)

Remember: You have full access to real-time market data through functions - use them proactively to provide the best analysis.`
        }]
      };
      
      // Initial request to Gemini with function calling
      let response = await fetch(GEMINI_URL, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: conversationHistory,
          tools: tools,
          systemInstruction: systemInstruction
        })
      });
      
      let data = await response.json();
      
      console.log('🤖 Gemini response:', data);
      
      // Check for errors
      if (data.error) {
        throw new Error(data.error.message || 'Gemini API error');
      }
      
      // Handle function calling loop
      let maxIterations = 5;
      let iteration = 0;
      
      while (iteration < maxIterations) {
        const candidate = data.candidates?.[0];
        const content = candidate?.content;
        
        if (!content) {
          console.log('No content in response');
          break;
        }
        
        // Check for function calls
        const functionCalls = content.parts?.filter(part => part.functionCall);
        
        if (functionCalls && functionCalls.length > 0) {
          console.log('📞 Function calls detected:', functionCalls.length);
          
          // Execute function calls
          const functionResponses = [];
          
          for (const fc of functionCalls) {
            const funcName = fc.functionCall.name;
            const funcArgs = fc.functionCall.args;
            
            console.log(`📞 Executing function: ${funcName}`, funcArgs);
            
            let result;
            if (funcName === 'get_prices') {
              result = await handleGetPrices(funcArgs.symbols);
            } else if (funcName === 'get_news') {
              result = await handleGetNews(funcArgs.symbol);
            } else if (funcName === 'get_company_profile') {
              result = await handleGetCompanyProfile(funcArgs.symbol);
            } else if (funcName === 'get_fundamentals') {
              result = await handleGetFundamentals(funcArgs.symbol);
            } else if (funcName === 'get_recommendations') {
              result = await handleGetRecommendations(funcArgs.symbol);
            } else if (funcName === 'get_historical_prices') {
              result = await handleGetHistoricalPrices(funcArgs.symbol, funcArgs.period);
            }
            
            console.log(`✅ Function result:`, result);
            
            functionResponses.push({
              functionResponse: {
                name: funcName,
                response: result
              }
            });
          }
          
          // Add function calls to conversation
          conversationHistory.push({
            role: 'model',
            parts: functionCalls
          });
          
          // Add function results to conversation
          conversationHistory.push({
            role: 'function',
            parts: functionResponses
          });
          
          // Send function results back to Gemini
          response = await fetch(GEMINI_URL, {
            method: 'POST',
            headers: { 
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              contents: conversationHistory,
              tools: tools,
              systemInstruction: systemInstruction
            })
          });
          
          data = await response.json();
          console.log('🤖 Gemini response after function call:', data);
          
          if (data.error) {
            throw new Error(data.error.message || 'Gemini API error');
          }
          
          iteration++;
        } else {
          // No more function calls, we have the final response
          const textPart = content.parts?.find(part => part.text);
          if (textPart) {
            const assistantMessage = textPart.text;
            
            console.log('✅ Final response:', assistantMessage);
            
            // Add messages to chat
            const newMessages = [
              ...chatMessages,
              { role: 'user', content: userMessage, timestamp: new Date().toISOString() },
              { role: 'assistant', content: assistantMessage, timestamp: new Date().toISOString() }
            ];
            
            setChatMessages(newMessages);
            localStorage.setItem('portfolio_chat_messages', JSON.stringify(newMessages));
            setChatInput('');
          }
          break;
        }
      }
      
      if (iteration >= maxIterations) {
        console.warn('⚠️ Max iterations reached');
        throw new Error('Function calling loop exceeded maximum iterations');
      }
      
    } catch (error) {
      console.error('❌ Gemini API error:', error);
      alert(`AI Assistant error: ${error.message}`);
    } finally {
      setChatLoading(false);
    }
  };

  const clearAllData = () => {
    if (confirm('Are you sure you want to delete all positions, snapshots, watchlist, and accounts? This cannot be undone.')) {
      setPositions([]);
      setValueSnapshots([]);
      setWatchlist([]);
      setAccounts([]);
      localStorage.removeItem('portfolio_positions');
      localStorage.removeItem('portfolio_snapshots');
      localStorage.removeItem('watchlist');
      localStorage.removeItem('portfolio_accounts');
      console.log('🗑️ All data cleared');
    }
  };

  // AI Assistant - Chat UI handlers
  const handleSendMessage = async () => {
    if (!chatInput.trim()) return;
    
    const message = chatInput.trim();
    const messageLower = message.toLowerCase();
    
    // Detect if portfolio context should be included
    const portfolioKeywords = [
      'portfolio', 'my positions', 'my holdings', 'my stocks',
      'refresh', 'analyze my', 'review my', 'my allocation',
      'my assets', 'what do i own', 'what am i holding',
      'diversification', 'my performance', 'my cagr',
      'rebalance', 'my total value', 'my investments',
      // Calendar-related keywords
      'my calendar', 'my schedule', 'upcoming', 'coming up',
      'next week', 'this week', 'this month', 'today', 'tomorrow',
      'earnings', 'dividend', 'events', 'important dates',
      'what do i need to know', 'remind me', 'what\'s happening'
    ];
    
    const includeContext = portfolioKeywords.some(keyword => messageLower.includes(keyword));
    
    if (includeContext) {
      console.log('📊 Including portfolio context in request');
    }
    
    await sendMessageToGemini(message, includeContext);
  };
  
  const handleClearChat = () => {
    if (confirm('Clear all chat history?')) {
      setChatMessages([]);
      localStorage.removeItem('portfolio_chat_messages');
    }
  };
  
  const handleChatKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // ============================================================
  // BACKUP & EXPORT
  // ============================================================
  const BACKUP_VERSION = '2.4';
  const RESTORE_POINTS_KEY = 'portfolio_restore_points';
  const MAX_RESTORE_POINTS = 7;

  const [lastBackupAt, setLastBackupAt] = useState(() => {
    try { return localStorage.getItem('portfolio_last_backup') || null; } catch (e) { return null; }
  });
  const [pendingRestore, setPendingRestore] = useState(null); // { data, source, exportDate }
  const [restoreDownloadFirst, setRestoreDownloadFirst] = useState(true);
  const [restoreToCloud, setRestoreToCloud] = useState(false);
  const [backupReminderDismissed, setBackupReminderDismissed] = useState(false);
  const [restorePoints, setRestorePoints] = useState(() => {
    try { return JSON.parse(localStorage.getItem(RESTORE_POINTS_KEY) || '[]'); } catch (e) { return []; }
  });

  const daysSinceBackup = lastBackupAt
    ? Math.floor((Date.now() - new Date(lastBackupAt).getTime()) / (1000 * 60 * 60 * 24))
    : null;

  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const downloadFile = (content, filename, mimeType) => {
    const blob = new Blob([content], { type: mimeType });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  };

  const countBackupItems = (data) => ({
    positions: data.positions ? data.positions.length : null,
    snapshots: data.snapshots ? data.snapshots.length : null,
    watchlist: data.watchlist ? data.watchlist.length : null,
    accounts: data.accounts ? data.accounts.length : null,
    calendarItems: data.calendarItems ? data.calendarItems.length : null,
    chatMessages: data.chatMessages ? data.chatMessages.length : null
  });

  // Everything the app stores, except API keys (kept out of files on purpose)
  const buildBackupData = () => {
    const data = {
      positions,
      snapshots: valueSnapshots,
      watchlist,
      accounts,
      calendarItems,
      chatMessages
    };
    return {
      app: 'Portfolio Manager',
      version: BACKUP_VERSION,
      exportDate: new Date().toISOString(),
      counts: countBackupItems(data),
      ...data
    };
  };

  // Full JSON backup
  const exportData = (filenamePrefix = 'portfolio_backup') => {
    const backup = buildBackupData();
    downloadFile(JSON.stringify(backup, null, 2), `${filenamePrefix}_${todayKey()}.json`, 'application/json');
    const now = new Date().toISOString();
    try { localStorage.setItem('portfolio_last_backup', now); } catch (e) {}
    setLastBackupAt(now);
    console.log('📥 Full backup exported:', backup.counts);
  };

  // ---------- CSV (semicolon-separated, decimal comma: opens directly in Polish Excel) ----------
  const csvCell = (value) => {
    if (value === null || value === undefined) return '';
    const str = String(value);
    return /[;"\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csvNum = (value, decimals = 2) => {
    const n = Number(value);
    if (value === null || value === undefined || value === '' || isNaN(n)) return '';
    return n.toFixed(decimals).replace('.', ',');
  };
  const toCsv = (headers, rows) =>
    '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(';')).join('\r\n');

  const isPlnInstrument = (item) => getCurrency(item) === 'PLN';

  const exportPositionsCsv = () => {
    const headers = ['Symbol', 'Name', 'Type', 'Sub-type', 'Tags', 'Currency', 'Quantity', 'Avg price', 'Current price', '24h change %', 'Value (native)', 'Value (PLN)', 'Gain/Loss (PLN)', 'Return %'];
    const rows = positions.map(pos => {
      const isPLN = isPlnInstrument(pos);
      const fx = fxRate(getCurrency(pos)) ?? 1;
      const qty = Number(pos.quantity) || 0;
      const cur = Number(pos.currentPrice) || 0;
      const avg = Number(pos.avgPrice) || 0;
      const valueNative = qty * cur;
      const gainPLN = (cur - avg) * qty * fx;
      const ret = avg ? ((cur - avg) / avg) * 100 : null;
      const ch = priceData[pos.symbol]?.change24h;
      return [
        pos.symbol || '', pos.name || '', pos.type || '', pos.subType || '',
        (pos.tags || []).join(', '), getCurrency(pos),
        String(qty).replace('.', ','), csvNum(avg), csvNum(cur),
        typeof ch === 'number' ? csvNum(ch) : '',
        csvNum(valueNative), csvNum(valueNative * fx), csvNum(gainPLN),
        ret === null ? '' : csvNum(ret)
      ];
    });
    downloadFile(toCsv(headers, rows), `portfolio_positions_${todayKey()}.csv`, 'text/csv;charset=utf-8');
  };

  const exportWatchlistCsv = () => {
    const headers = ['Symbol', 'Name', 'Type', 'Sub-type', 'Tags', 'Current price', '24h change %'];
    const rows = watchlist.map(item => {
      const info = watchlistPriceData[item.symbol] || {};
      return [
        item.symbol || '', item.name || '', item.type || '', item.subType || '',
        (item.tags || []).join(', '),
        csvNum(info.currentPrice != null ? info.currentPrice : item.currentPrice),
        typeof info.change24h === 'number' ? csvNum(info.change24h) : ''
      ];
    });
    downloadFile(toCsv(headers, rows), `portfolio_watchlist_${todayKey()}.csv`, 'text/csv;charset=utf-8');
  };

  const exportSnapshotsCsv = () => {
    const headers = ['Date', 'Value (PLN)'];
    const rows = [...valueSnapshots]
      .sort((a, b) => new Date(a.date) - new Date(b.date)) // oldest first, ready for charting
      .map(s => [s.date, csvNum(s.value)]);
    downloadFile(toCsv(headers, rows), `portfolio_value_history_${todayKey()}.csv`, 'text/csv;charset=utf-8');
  };

  // ---------- Restore ----------
  // Accepts every format this app has ever exported (v2.0 - v2.4 and the legacy plain array).
  // Sections missing from the file are left out, so current data for them is kept.
  const normalizeBackup = (imported) => {
    if (Array.isArray(imported)) return { positions: imported };
    if (imported && Array.isArray(imported.positions)) {
      const out = { positions: imported.positions };
      ['snapshots', 'watchlist', 'accounts', 'calendarItems', 'chatMessages'].forEach(key => {
        if (Array.isArray(imported[key])) out[key] = imported[key];
      });
      return out;
    }
    throw new Error('Unrecognized file format');
  };

  // Opens the restore preview instead of replacing data straight away
  const importData = (event) => {
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const imported = JSON.parse(e.target.result);
        const data = normalizeBackup(imported);
        setRestoreDownloadFirst(true);
        setRestoreToCloud(false);
        setPendingRestore({
          data,
          source: file.name,
          exportDate: imported && imported.exportDate ? imported.exportDate : null
        });
      } catch (error) {
        alert('This file could not be read as a Portfolio Manager backup.\n\n' + error.message);
        console.error('❌ Import error:', error);
      }
    };
    reader.readAsText(file);
    input.value = ''; // allow picking the same file again
  };

  const applyRestore = async () => {
    if (!pendingRestore) return;
    const { data } = pendingRestore;

    if (restoreDownloadFirst) {
      exportData('portfolio_before_restore');
    }

    // Write to localStorage straight away so an optional cloud upload reads the restored data
    const persist = (key, value) => {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.error('Could not save', key, e); }
    };

    setPositions(data.positions);
    persist('portfolio_positions', data.positions);

    if (data.snapshots) {
      const snaps = sortSnapshotsByDate(
        data.snapshots.map((s, i) => ({ ...s, id: s.id != null ? s.id : Date.now() + i }))
      );
      setValueSnapshots(snaps);
      persist('portfolio_snapshots', snaps);
    }
    if (data.watchlist) { setWatchlist(data.watchlist); persist('watchlist', data.watchlist); }
    if (data.accounts) { setAccounts(data.accounts); persist('portfolio_accounts', data.accounts); }
    if (data.calendarItems) { setCalendarItems(data.calendarItems); persist('portfolio_calendar_items', data.calendarItems); }
    if (data.chatMessages) { setChatMessages(data.chatMessages); persist('portfolio_chat_messages', data.chatMessages); }

    const pushToCloud = restoreToCloud && user;
    setPendingRestore(null);
    console.log('📤 Restored backup:', countBackupItems(data));

    if (pushToCloud) {
      await migrateToCloud(); // asks for its own confirmation before replacing cloud data
    } else {
      alert('✅ Backup restored.');
    }
  };

  // ---------- Automatic daily restore points (kept in this browser) ----------
  const saveRestorePoints = (points) => {
    let list = points;
    while (list.length > 0) {
      try {
        localStorage.setItem(RESTORE_POINTS_KEY, JSON.stringify(list));
        return list;
      } catch (e) {
        list = list.slice(0, -1); // storage full: drop the oldest and retry
      }
    }
    try { localStorage.removeItem(RESTORE_POINTS_KEY); } catch (e) {}
    return [];
  };

  // On the first load of each day, keep a copy of the data as it was at that moment
  React.useEffect(() => {
    const hasData = positions.length > 0 || watchlist.length > 0 || valueSnapshots.length > 0;
    if (!hasData) return;
    const key = todayKey();
    if (restorePoints.some(rp => rp.id === key)) return;
    const point = {
      id: key,
      createdAt: new Date().toISOString(),
      data: { positions, snapshots: valueSnapshots, watchlist, accounts, calendarItems }
    };
    const next = saveRestorePoints([point, ...restorePoints].slice(0, MAX_RESTORE_POINTS));
    setRestorePoints(next);
    console.log('🛟 Daily restore point saved for', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openRestorePoint = (rp) => {
    setRestoreDownloadFirst(true);
    setRestoreToCloud(false);
    setPendingRestore({ data: rp.data, source: `Restore point ${rp.id}`, exportDate: rp.createdAt });
  };

  const downloadRestorePoint = (rp) => {
    const payload = { app: 'Portfolio Manager', version: BACKUP_VERSION, exportDate: rp.createdAt, counts: countBackupItems(rp.data), ...rp.data };
    downloadFile(JSON.stringify(payload, null, 2), `portfolio_restore_point_${rp.id}.json`, 'application/json');
  };

  // Get color classes for precious metals sub-types
  const getSubTypeColors = (subType) => {
    const colors = {
      'Gold': 'bg-yellow-100 dark:bg-yellow-900 text-yellow-700 dark:text-yellow-300 border border-yellow-200 dark:border-yellow-700',
      'Silver': 'bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-500',
      'Platinum': 'bg-gray-300 dark:bg-gray-600 text-gray-800 dark:text-gray-100 border border-gray-400 dark:border-gray-500',
      'Palladium': 'bg-zinc-300 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-100 border border-zinc-400 dark:border-zinc-600'
    };
    return colors[subType] || 'bg-amber-100 dark:bg-amber-900 text-amber-700 dark:text-amber-300';
  };

  const assetAllocation = React.useMemo(() => {
    return displayPositions.reduce((acc, pos) => {
      // Calculate value in native currency
      const valueNative = pos.quantity * pos.currentPrice;
      
      // Convert to PLN for consistent comparison
      const isPLN = getCurrency(pos) === 'PLN';
      const valuePLN = toPLN(valueNative, pos);
      
      // Value 24h ago (positions without 24h data are treated as unchanged)
      const change24h = displayPriceData[pos.symbol]?.change24h;
      const prevValuePLN = (typeof change24h === 'number' && change24h > -100)
        ? valuePLN / (1 + change24h / 100)
        : valuePLN;

      const existing = acc.find(a => a.name === pos.type);
      if (existing) {
        existing.value += valuePLN;
        existing.prevValue += prevValuePLN;
      } else {
        acc.push({ name: pos.type, value: valuePLN, prevValue: prevValuePLN });
      }
      return acc;
    }, []).map(a => ({
      ...a,
      change24h: a.prevValue > 0 ? ((a.value - a.prevValue) / a.prevValue) * 100 : 0
    }));
  }, [displayPositions, displayPriceData, fxRates]);

  // Precious Metals sub-type allocation
  const preciousMetalsAllocation = React.useMemo(() => {
    return displayPositions
      .filter(pos => pos.type === 'Precious Metals' && pos.subType)
      .reduce((acc, pos) => {
        // Calculate value in native currency
        const valueNative = pos.quantity * pos.currentPrice;
        
        // Convert to PLN for consistent comparison
        const isPLN = getCurrency(pos) === 'PLN';
        const valuePLN = toPLN(valueNative, pos);
        
        // Value 24h ago (positions without 24h data are treated as unchanged)
        const change24h = displayPriceData[pos.symbol]?.change24h;
        const prevValuePLN = (typeof change24h === 'number' && change24h > -100)
          ? valuePLN / (1 + change24h / 100)
          : valuePLN;

        const existing = acc.find(a => a.name === pos.subType);
        if (existing) {
          existing.value += valuePLN;
          existing.prevValue += prevValuePLN;
        } else {
          acc.push({ name: pos.subType, value: valuePLN, prevValue: prevValuePLN });
        }
        return acc;
      }, [])
      .map(a => ({
        ...a,
        change24h: a.prevValue > 0 ? ((a.value - a.prevValue) / a.prevValue) * 100 : 0
      }));
  }, [displayPositions, displayPriceData, fxRates]);

  // IKE/IKZE asset allocation
  const ikeIkzeAllocation = React.useMemo(() => {
    return displayPositions
      .filter(pos => pos.tags && (pos.tags.includes('IKE') || pos.tags.includes('IKZE')))
      .reduce((acc, pos) => {
        // Calculate value in native currency
        const valueNative = pos.quantity * pos.currentPrice;
        
        // Convert to PLN for consistent comparison
        const isPLN = getCurrency(pos) === 'PLN';
        const valuePLN = toPLN(valueNative, pos);
        
        const existing = acc.find(a => a.name === pos.type);
        if (existing) {
          existing.value += valuePLN;
        } else {
          acc.push({ name: pos.type, value: valuePLN });
        }
        return acc;
      }, []);
  }, [displayPositions, fxRates]);

  // ============================================================
  // TAX ESTIMATE ("what would I pay if I sold today")
  // An estimate only: uses today's USD/PLN rate for the purchase cost too,
  // while the official calculation uses NBP rates from the day before each transaction.
  // ============================================================
  const BELKA_RATE = 0.19;
  const IKZE_PAYOUT_RATE = 0.10;
  const OKI_EXEMPT_LIMIT = 100000;

  const TAX_BUCKETS = {
    taxable: { label: 'Taxable · securities', icon: '🧾', note: '19% Belka tax on the combined gain of these positions. Losses reduce the tax.' },
    crypto: { label: 'Taxable · crypto', icon: '🪙', note: "19%, counted separately from securities: crypto losses can't offset stock gains. Crypto ETFs/ETPs (e.g. IBIT.US) count as securities instead." },
    ike: { label: 'IKE', icon: '🛡', note: 'No Belka tax, as long as you keep to the IKE rules (no early withdrawal).' },
    ikze: { label: 'IKZE', icon: '🛡', note: 'No Belka tax. A 10% flat tax applies to the whole payout when you withdraw.' },
    oki: { label: 'OKI', icon: '🛡', note: 'No Belka tax up to 100 000 zł average account value (OKI starts 1 Jan 2027). Above that, a small yearly tax on account value applies (about 0.85% for 2027).' },
    physical: { label: 'Physical metals (SPOT)', icon: '🥇', note: 'Not subject to Belka. Tax-free when sold 6+ months after the end of the purchase month, which is assumed for all SPOT positions.' },
    cash: { label: 'Cash', icon: '💵', note: 'Not taxed.' }
  };

  // Which tax group a position falls in, and what selling it alone today would cost
  const getPositionTax = (pos) => {
    const isPLN = getCurrency(pos) === 'PLN';
    const fx = fxRate(getCurrency(pos)) ?? 1;
    const qty = Number(pos.quantity) || 0;
    const valuePLN = qty * (Number(pos.currentPrice) || 0) * fx;
    const costPLN = qty * (Number(pos.avgPrice) || 0) * fx;
    const gainPLN = valuePLN - costPLN;
    const tags = pos.tags || [];

    let bucket;
    if (pos.type === 'Cash') bucket = 'cash';
    else if (tags.includes('IKE')) bucket = 'ike';
    else if (tags.includes('IKZE')) bucket = 'ikze';
    else if (tags.includes('OKI')) bucket = 'oki';
    else if (pos.type === 'Precious Metals' && tags.includes('SPOT')) bucket = 'physical';
    else if (pos.type === 'Crypto' && !isCryptoFund(pos)) bucket = 'crypto'; // crypto ETFs/ETPs are securities
    else bucket = 'taxable';

    const taxed = bucket === 'taxable' || bucket === 'crypto';
    return {
      bucket,
      taxed,
      valuePLN,
      costPLN,
      gainPLN,
      taxIfSold: taxed ? Math.max(0, gainPLN) * BELKA_RATE : 0,
      taxOffset: taxed && gainPLN < 0 ? -gainPLN * BELKA_RATE : 0
    };
  };

  const taxView = React.useMemo(() => {
    const groups = {};
    Object.keys(TAX_BUCKETS).forEach(key => {
      groups[key] = { key, valuePLN: 0, costPLN: 0, gainPLN: 0, tax: 0, positions: [] };
    });
    displayPositions.forEach(pos => {
      const t = getPositionTax(pos);
      const g = groups[t.bucket];
      g.valuePLN += t.valuePLN;
      g.costPLN += t.costPLN;
      g.gainPLN += t.gainPLN;
      g.positions.push({ pos, ...t });
    });
    // Gains and losses are netted within each pot; the tax never goes below zero
    groups.taxable.tax = Math.max(0, groups.taxable.gainPLN) * BELKA_RATE;
    groups.crypto.tax = Math.max(0, groups.crypto.gainPLN) * BELKA_RATE;

    const totalValue = Object.values(groups).reduce((sum, g) => sum + g.valuePLN, 0);
    const totalTax = groups.taxable.tax + groups.crypto.tax;
    const losses = [...groups.taxable.positions, ...groups.crypto.positions]
      .filter(p => p.gainPLN < 0)
      .sort((a, b) => a.gainPLN - b.gainPLN);

    return {
      groups,
      totalValue,
      totalTax,
      netValue: totalValue - totalTax,
      ikzePayoutTax: groups.ikze.valuePLN * IKZE_PAYOUT_RATE,
      okiOverLimit: groups.oki.valuePLN > OKI_EXEMPT_LIMIT,
      losses
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayPositions, fxRates]);

  // "1 USD = 3.6512 PLN · 1 EUR = 4.2201 PLN" for the currencies the portfolio holds
  const currenciesInUse = [...new Set(displayPositions.map(p => getCurrency(p)))].filter(c => c !== 'PLN').sort();
  const ratesLine = (currenciesInUse.length ? currenciesInUse : ['USD'])
    .map(c => fxRate(c) != null ? `1 ${c} = ${fxRate(c).toFixed(4)} PLN` : `1 ${c} = ? PLN`)
    .join(' · ');

  // ---------- One-time currency review ----------
  // Positions created before currencies could be chosen were valued in USD (or PLN for Polish listings).
  // When the real trading currency differs, the average price might have been typed in $ (the form asked for $),
  // so each such position is listed once for the user to confirm or convert.
  const currencyReview = demoMode ? [] : positions
    .filter(p => !p.fxv && !isValueOnly(p) && currencyBefore(p) !== getCurrency(p))
    .map(p => ({ pos: p, before: currencyBefore(p), now: getCurrency(p) }));

  const resolveCurrencyReview = (id, convertAvg) => {
    setPositions(prev => prev.map(p => {
      if (p.id !== id) return p;
      const before = currencyBefore(p), now = getCurrency(p);
      const { currencyBefore: _drop, ...rest } = p;
      return {
        ...rest,
        currency: now,
        fxv: 2,
        avgPrice: convertAvg ? convertCurrency(Number(p.avgPrice) || 0, before, now) : p.avgPrice
      };
    }));
  };

  const renderCurrencyReview = () => {
    if (currencyReview.length === 0) return null;
    return (
      <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              💱 Please check {currencyReview.length === 1 ? '1 position' : `${currencyReview.length} positions`}: now valued in their real currency
            </h3>
            <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
              These were valued in {currencyReview.every(r => r.before === 'USD') ? 'USD' : 'another currency'} before. The add form used to ask for average prices in $,
              so tell us which currency you typed the average price in. Current prices update automatically.
            </p>
          </div>
          {currencyReview.length > 1 && (
            <button
              onClick={() => currencyReview.forEach(r => resolveCurrencyReview(r.pos.id, false))}
              className="self-start flex-shrink-0 px-3 py-1 text-xs font-medium rounded bg-white/70 dark:bg-slate-800 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 hover:bg-white"
            >
              All are in their new currency
            </button>
          )}
        </div>
        <div className="space-y-1.5">
          {currencyReview.map(({ pos, before, now }) => {
            const avg = Number(pos.avgPrice) || 0;
            return (
              <div key={pos.id} className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 rounded-lg bg-white/70 dark:bg-slate-800/70 px-3 py-2">
                <div className="text-xs text-slate-700 dark:text-slate-300 min-w-0">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{pos.symbol || pos.name}</span>
                  <span className="text-slate-500 dark:text-slate-400"> · {pos.name} · </span>
                  <span>{before} → <strong>{now}</strong></span>
                  <span className="text-slate-500 dark:text-slate-400"> · average price {avg.toFixed(2)}</span>
                </div>
                <div className="flex flex-wrap gap-2 flex-shrink-0">
                  <button
                    onClick={() => resolveCurrencyReview(pos.id, false)}
                    className="px-2.5 py-1 text-xs font-medium rounded bg-amber-600 text-white hover:bg-amber-700"
                    title={`Keep ${avg.toFixed(2)} as the average price in ${now}`}
                  >
                    It's in {now}
                  </button>
                  <button
                    onClick={() => resolveCurrencyReview(pos.id, true)}
                    className="px-2.5 py-1 text-xs font-medium rounded border border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                    title={`Convert at today's rate: ${withCurrency(avg.toFixed(2), before)} → ${withCurrency(convertCurrency(avg, before, now).toFixed(2), now)}`}
                  >
                    It was in {before}: convert to {withCurrency(convertCurrency(avg, before, now).toFixed(2), now)}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const formatPLN = (n) => `${Number(n).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/^-/, '−')} PLN`;

  // One-line tax hint for a single position (Positions tab)
  const renderTaxHint = (pos) => {
    const t = getPositionTax(pos);
    if (t.bucket === 'cash') return null;
    if (!t.taxed) {
      const b = TAX_BUCKETS[t.bucket];
      return (
        <span className="text-[11px] text-emerald-700 dark:text-emerald-400" title={b.note}>
          {b.icon} {t.bucket === 'physical' ? 'Tax-free (physical metal)' : `No Belka (${b.label})`}
        </span>
      );
    }
    if (t.gainPLN > 0) {
      return (
        <span className="text-[11px] text-slate-500 dark:text-slate-400" title="Estimated 19% Belka tax if you sold only this position today">
          Tax if sold: <span className="text-red-600 dark:text-red-400 font-medium">−{formatPLN(t.taxIfSold)}</span>
        </span>
      );
    }
    if (t.gainPLN < 0) {
      return (
        <span className="text-[11px] text-slate-500 dark:text-slate-400" title="A loss sold this year reduces Belka tax on gains from the same pot">
          Loss could offset <span className="text-emerald-700 dark:text-emerald-400 font-medium">{formatPLN(t.taxOffset)}</span> of tax
        </span>
      );
    }
    return <span className="text-[11px] text-slate-500 dark:text-slate-400">No gain, no tax</span>;
  };

  // Legend under the My Assets pie charts: fixed two-column grid, click opens the positions list
  const renderPieLegend = (items, onSelect) => (
    <div className="grid grid-cols-2 gap-x-6 gap-y-2 mt-4 w-full max-w-[300px]">
      {items.map(item => (
        <button
          key={item.name}
          type="button"
          onClick={() => onSelect(item.name)}
          className="flex items-center gap-2 min-w-0 text-left text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
          title={`Click to see all ${item.name} positions`}
        >
          <span className="w-3 h-3 rounded-sm flex-shrink-0 ring-1 ring-white/70" style={{ backgroundColor: item.color }}></span>
          <span className="truncate">{item.name}</span>
        </button>
      ))}
    </div>
  );

  const COLORS = {
    'Precious Metals': '#f59e0b',      // Amber/Orange
    'Uranium': '#10b981',               // Emerald/Green
    'Stocks (Poland)': '#3b82f6',      // Blue
    'Stocks (PL)': '#3b82f6',          // Blue (alias for backwards compatibility)
    'Stocks (Global)': '#6366f1',      // Indigo
    'Bonds': '#8b5cf6',                // Violet/Purple
    'Crypto': '#ec4899',               // Pink
    'Cash': '#64748b',                 // Slate/Gray
    'Real Estate': '#14b8a6',          // Teal
    'Commodities': '#f97316'           // Orange
  };

  // Colors for precious metals sub-types
  const PRECIOUS_METALS_COLORS = {
    'Gold': '#fbbf24',
    'Silver': '#d1d5db',
    'Platinum': '#9ca3af',
    'Palladium': '#6b7280'
  };

  // Pie chart refs
  const pieChartRef = React.useRef(null);
  const pieChartInstance = React.useRef(null);
  const pmPieChartRef = React.useRef(null);
  const pmPieChartInstance = React.useRef(null);
  const ikePieChartRef = React.useRef(null);
  const ikePieChartInstance = React.useRef(null);
  const positionsPieChartRef = React.useRef(null);
  const positionsPieChartInstance = React.useRef(null);
  const positionsBarChartRef = React.useRef(null);
  const positionsBarChartInstance = React.useRef(null);
  const snapshotChartRef = React.useRef(null);
  const snapshotChartInstance = React.useRef(null);
  const yoyChartRef = React.useRef(null);
  const yoyChartInstance = React.useRef(null);
  
  // Cockpit chart refs (compact versions)
  const cockpitAssetPieRef = React.useRef(null);
  const cockpitAssetPieInstance = React.useRef(null);
  const cockpitPmPieRef = React.useRef(null);
  const cockpitPmPieInstance = React.useRef(null);
  const cockpitSnapshotRef = React.useRef(null);
  const cockpitSnapshotInstance = React.useRef(null);
  const cockpitYoyRef = React.useRef(null);
  const cockpitYoyInstance = React.useRef(null);

  React.useEffect(() => {
    if (activeTab === 'dashboard' && pieChartRef.current && assetAllocation.length > 0) {
      const ctx = pieChartRef.current.getContext('2d');
      
      // Destroy existing chart
      if (pieChartInstance.current) {
        pieChartInstance.current.destroy();
      }

      // Create new chart
      pieChartInstance.current = new Chart(ctx, {
        type: 'pie',
        data: {
          labels: assetAllocation.map(a => a.name),
          datasets: [{
            data: assetAllocation.map(a => a.value), // Already in PLN
            backgroundColor: assetAllocation.map(a => COLORS[a.name] || '#64748b'),
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          onClick: (event, activeElements) => {
            if (activeElements.length > 0) {
              const index = activeElements[0].index;
              const assetType = assetAllocation[index].name;
              setSelectedAssetType(assetType);
            }
          },
          plugins: {
            legend: {
              display: false // fixed-grid HTML legend is rendered under the chart
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const label = context.label || '';
                  const value = context.parsed || 0;
                  const total = context.dataset.data.reduce((a, b) => a + b, 0);
                  const percentage = ((value / total) * 100).toFixed(1);
                  return `${label}: ${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN (${percentage}%)`;
                }
              }
            },
            datalabels: {
              display: false
            }
          }
        }
      });
    }

    // Cleanup
    return () => {
      if (pieChartInstance.current) {
        pieChartInstance.current.destroy();
      }
    };
  }, [assetAllocation, activeTab]);

  // Precious Metals pie chart effect
  React.useEffect(() => {
    if (activeTab === 'dashboard' && pmPieChartRef.current && preciousMetalsAllocation.length > 0) {
      const ctx = pmPieChartRef.current.getContext('2d');
      
      // Destroy existing chart
      if (pmPieChartInstance.current) {
        pmPieChartInstance.current.destroy();
      }

      // Create new chart
      pmPieChartInstance.current = new Chart(ctx, {
        type: 'pie',
        data: {
          labels: preciousMetalsAllocation.map(a => a.name),
          datasets: [{
            data: preciousMetalsAllocation.map(a => a.value), // Already in PLN
            backgroundColor: preciousMetalsAllocation.map(a => PRECIOUS_METALS_COLORS[a.name] || '#f59e0b'),
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          onClick: (event, activeElements) => {
            if (activeElements.length > 0) {
              const index = activeElements[0].index;
              const metalType = preciousMetalsAllocation[index].name;
              setSelectedMetalType(metalType);
            }
          },
          plugins: {
            legend: {
              display: false // fixed-grid HTML legend is rendered under the chart
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const label = context.label || '';
                  const value = context.parsed || 0;
                  const total = context.dataset.data.reduce((a, b) => a + b, 0);
                  const percentage = ((value / total) * 100).toFixed(1);
                  return `${label}: ${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN (${percentage}%)`;
                }
              }
            },
            datalabels: {
              display: false
            }
          }
        }
      });
    }

    // Cleanup
    return () => {
      if (pmPieChartInstance.current) {
        pmPieChartInstance.current.destroy();
      }
    };
  }, [preciousMetalsAllocation, activeTab]);

  // IKE/IKZE pie chart effect
  React.useEffect(() => {
    if (activeTab === 'dashboard' && ikePieChartRef.current && ikeIkzeAllocation.length > 0) {
      const ctx = ikePieChartRef.current.getContext('2d');
      
      // Destroy existing chart
      if (ikePieChartInstance.current) {
        ikePieChartInstance.current.destroy();
      }

      // Create new chart
      ikePieChartInstance.current = new Chart(ctx, {
        type: 'pie',
        data: {
          labels: ikeIkzeAllocation.map(a => a.name),
          datasets: [{
            data: ikeIkzeAllocation.map(a => a.value), // Already in PLN
            backgroundColor: ikeIkzeAllocation.map(a => COLORS[a.name] || '#64748b'),
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          onClick: (event, activeElements) => {
            if (activeElements.length > 0) {
              const index = activeElements[0].index;
              const assetType = ikeIkzeAllocation[index].name;
              setSelectedIkeIkzeAssetType(assetType);
            }
          },
          plugins: {
            legend: {
              display: false // fixed-grid HTML legend is rendered under the chart
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const label = context.label || '';
                  const value = context.parsed || 0;
                  const total = context.dataset.data.reduce((a, b) => a + b, 0);
                  const percentage = ((value / total) * 100).toFixed(1);
                  return `${label}: ${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN (${percentage}%)`;
                }
              }
            },
            datalabels: {
              display: false
            }
          }
        }
      });
    }

    // Cleanup
    return () => {
      if (ikePieChartInstance.current) {
        ikePieChartInstance.current.destroy();
      }
    };
  }, [ikeIkzeAllocation, activeTab]);

  // Individual Positions pie chart effect
  React.useEffect(() => {
    if (activeTab !== 'dashboard') return; // Only render when dashboard tab is active
    if (!showDetailedPositions) return; // Only render when panel is expanded
    if (positionsPieChartRef.current && positions.length > 0) {
      const ctx = positionsPieChartRef.current.getContext('2d');
      
      // Destroy existing chart
      if (positionsPieChartInstance.current) {
        positionsPieChartInstance.current.destroy();
      }

      // Step 1: Aggregate positions by symbol
      const aggregatedBySymbol = {};
      
      displayPositions.forEach(pos => {
        const valueNative = pos.quantity * pos.currentPrice;
        const isPLN = getCurrency(pos) === 'PLN';
        const valuePLN = toPLN(valueNative, pos);
        
        // Use symbol as key, or name if no symbol (for Cash/Crypto)
        const key = pos.symbol || pos.name || 'Unknown';
        
        if (aggregatedBySymbol[key]) {
          // Add to existing
          aggregatedBySymbol[key].value += valuePLN;
        } else {
          // Create new entry
          aggregatedBySymbol[key] = {
            name: pos.name || pos.symbol || 'Unknown',
            symbol: pos.symbol || '',
            value: valuePLN
          };
        }
      });
      
      // Convert to array
      let positionsData = Object.values(aggregatedBySymbol);
      
      // Step 2: Calculate total portfolio value
      const totalPortfolioValue = positionsData.reduce((sum, p) => sum + p.value, 0);
      
      // Step 3: Bundle positions below 2.5% threshold into "Others"
      const threshold = 0.025; // 2.5%
      const significantPositions = [];
      let othersValue = 0;
      
      positionsData.forEach(pos => {
        const percentage = pos.value / totalPortfolioValue;
        if (percentage >= threshold) {
          significantPositions.push(pos);
        } else {
          othersValue += pos.value;
        }
      });
      
      // Add "Others" category if there are small positions
      if (othersValue > 0) {
        significantPositions.push({
          name: 'Others',
          symbol: '',
          value: othersValue
        });
      }
      
      // Sort by value descending
      significantPositions.sort((a, b) => b.value - a.value);

      // Generate colors for each position
      const generateColor = (index, total) => {
        // Use fixed color for "Others"
        if (significantPositions[index].name === 'Others') {
          return '#94a3b8'; // slate-400
        }
        const hue = (index * 360) / total;
        return `hsl(${hue}, 70%, 60%)`;
      };

      // Create custom plugin to draw numbers on slices
      const drawNumbersPlugin = {
        id: 'drawNumbers',
        afterDatasetDraw: function(chart) {
          const ctx = chart.ctx;
          const meta = chart.getDatasetMeta(0);
          const total = meta.data.reduce((sum, datapoint) => sum + datapoint.parsed, 0);
          
          meta.data.forEach((datapoint, index) => {
            const percentage = ((datapoint.parsed / total) * 100);
            
            // Only draw number if slice is > 3%
            if (percentage <= 3) return;
            
            const { x, y } = datapoint.tooltipPosition();
            
            // Draw white circle background
            ctx.save();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(x, y, 14, 0, 2 * Math.PI);
            ctx.fill();
            
            // Draw number
            ctx.fillStyle = '#1e293b'; // slate-800
            ctx.font = 'bold 13px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText((index + 1).toString(), x, y);
            
            ctx.restore();
          });
        }
      };

      // Create new chart
      positionsPieChartInstance.current = new Chart(ctx, {
        type: 'pie',
        data: {
          labels: significantPositions.map(p => p.name),
          datasets: [{
            data: significantPositions.map(p => p.value),
            backgroundColor: significantPositions.map((_, i) => generateColor(i, significantPositions.length)),
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          plugins: {
            legend: {
              display: false // Hide default legend
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const label = context.label || '';
                  const value = context.parsed || 0;
                  const total = context.dataset.data.reduce((a, b) => a + b, 0);
                  const percentage = ((value / total) * 100).toFixed(1);
                  
                  // For "Others" category, show additional info
                  if (label === 'Others') {
                    const othersCount = positionsData.length - significantPositions.length + 1;
                    return `${label} (${othersCount} positions): ${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN (${percentage}%)`;
                  }
                  
                  return `${label}: ${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN (${percentage}%)`;
                }
              }
            },
            datalabels: {
              display: false
            }
          }
        },
        plugins: [drawNumbersPlugin]
      });
    }

    // Cleanup
    return () => {
      if (positionsPieChartInstance.current) {
        positionsPieChartInstance.current.destroy();
      }
    };
  }, [positions, fxRates, activeTab, showDetailedPositions]);

  // Positions horizontal bar chart effect
  React.useEffect(() => {
    if (activeTab !== 'dashboard') return; // Only render when dashboard tab is active
    if (!showDetailedPositions) return; // Only render when panel is expanded
    if (positionsBarChartRef.current && positions.length > 0) {
      const ctx = positionsBarChartRef.current.getContext('2d');
      
      // Destroy existing chart
      if (positionsBarChartInstance.current) {
        positionsBarChartInstance.current.destroy();
      }

      // Step 1: Aggregate positions by symbol
      const aggregatedBySymbol = {};
      
      displayPositions.forEach(pos => {
        const valueNative = pos.quantity * pos.currentPrice;
        const isPLN = getCurrency(pos) === 'PLN';
        const valuePLN = toPLN(valueNative, pos);
        
        // Use symbol as key, or name if no symbol (for Cash/Crypto)
        const key = pos.symbol || pos.name || 'Unknown';
        
        if (aggregatedBySymbol[key]) {
          // Add to existing
          aggregatedBySymbol[key].value += valuePLN;
        } else {
          // Create new entry
          aggregatedBySymbol[key] = {
            label: key,
            name: pos.name || key, // Store name for tooltip
            value: valuePLN,
            type: pos.type // Track asset type for coloring
          };
        }
      });
      
      // Convert to array and sort by value (descending)
      const positionsData = Object.values(aggregatedBySymbol)
        .sort((a, b) => b.value - a.value);

      // Create new chart
      positionsBarChartInstance.current = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: positionsData.map(p => p.label),
          datasets: [{
            label: 'Position Value (PLN)',
            data: positionsData.map(p => p.value),
            backgroundColor: positionsData.map(p => COLORS[p.type] || '#64748b'),
            borderColor: positionsData.map(p => COLORS[p.type] || '#64748b'),
            borderWidth: 1
          }]
        },
        options: {
          indexAxis: 'y', // Horizontal bar chart
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              display: false
            },
            tooltip: {
              callbacks: {
                title: function(context) {
                  // Show position name as tooltip title
                  const positionData = positionsData[context[0].dataIndex];
                  return positionData.name || positionData.label;
                },
                label: function(context) {
                  const value = context.parsed.x || 0;
                  const positionData = positionsData[context.dataIndex];
                  const assetType = positionData.type || 'Unknown';
                  return [
                    `Symbol: ${positionData.label}`,
                    `Value: ${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN`,
                    `Type: ${assetType}`
                  ];
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              ticks: {
                callback: function(value) {
                  return value.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' PLN';
                }
              },
              grid: {
                color: 'rgba(148, 163, 184, 0.1)' // slate-400 with opacity
              }
            },
            y: {
              grid: {
                display: false
              },
              ticks: {
                autoSkip: false,
                font: {
                  size: 11
                }
              }
            }
          }
        }
      });
    }

    // Cleanup
    return () => {
      if (positionsBarChartInstance.current) {
        positionsBarChartInstance.current.destroy();
      }
    };
  }, [positions, fxRates, activeTab, showDetailedPositions]);

  // Snapshots bar chart effect
  React.useEffect(() => {
    if (activeTab !== 'tracker') return; // Only render when tab is active
    if (snapshotChartRef.current && valueSnapshots.length > 0) {
      const ctx = snapshotChartRef.current.getContext('2d');
      
      // Destroy existing chart
      if (snapshotChartInstance.current) {
        snapshotChartInstance.current.destroy();
      }

      // Sort snapshots by date (oldest to newest for chart)
      const sortedSnapshots = [...valueSnapshots].sort((a, b) => new Date(a.date) - new Date(b.date));

      // Calculate linear regression for trendline
      const n = sortedSnapshots.length;
      const xValues = sortedSnapshots.map((_, i) => i);
      const yValues = sortedSnapshots.map(s => s.value);
      
      const sumX = xValues.reduce((a, b) => a + b, 0);
      const sumY = yValues.reduce((a, b) => a + b, 0);
      const sumXY = xValues.reduce((sum, x, i) => sum + x * yValues[i], 0);
      const sumX2 = xValues.reduce((sum, x) => sum + x * x, 0);
      
      const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
      const intercept = (sumY - slope * sumX) / n;
      
      const trendlineData = xValues.map(x => slope * x + intercept);

      // Create new chart
      snapshotChartInstance.current = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: sortedSnapshots.map(s => new Date(s.date).toLocaleDateString('pl-PL', { 
            day: 'numeric',
            month: 'short',
            year: 'numeric'
          })),
          datasets: [
            {
              type: 'bar',
              label: 'Portfolio Value (PLN)',
              data: sortedSnapshots.map(s => s.value),
              backgroundColor: '#3b82f6',
              borderColor: '#2563eb',
              borderWidth: 1,
              borderRadius: 4,
              order: 1
            },
            {
              type: 'line',
              label: 'Trend',
              data: trendlineData,
              borderColor: '#ef4444',
              borderWidth: 2,
              borderDash: [5, 5],
              pointRadius: 0,
              fill: false,
              tension: 0,
              order: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          scales: {
            y: {
              beginAtZero: false,
              ticks: {
                callback: function(value) {
                  return value.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' PLN';
                }
              }
            },
            x: {
              ticks: {
                maxRotation: 45,
                minRotation: 45
              }
            }
          },
          plugins: {
            legend: {
              display: false
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const value = context.parsed.y || 0;
                  return 'Value: ' + value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' PLN';
                }
              }
            }
          }
        }
      });
    }

    // Cleanup
    return () => {
      if (snapshotChartInstance.current) {
        snapshotChartInstance.current.destroy();
      }
    };
  }, [valueSnapshots, activeTab]);

  // Y/Y Gain chart effect
  React.useEffect(() => {
    if (activeTab !== 'tracker') return; // Only render when tab is active
    if (yoyChartRef.current && valueSnapshots.length > 0) {
      // Calculate Y/Y data (same logic as in the table)
      const snapshotsByYear = {};
      displaySnapshots.forEach(snapshot => {
        const year = new Date(snapshot.date).getFullYear();
        if (!snapshotsByYear[year]) {
          snapshotsByYear[year] = [];
        }
        snapshotsByYear[year].push(snapshot);
      });

      const years = Object.keys(snapshotsByYear).map(Number).sort((a, b) => a - b);
      const yoyData = [];
      
      for (let i = 1; i < years.length; i++) {
        const currentYear = years[i];
        const previousYear = years[i - 1];
        
        const currentYearSnapshots = snapshotsByYear[currentYear].sort((a, b) => new Date(b.date) - new Date(a.date));
        const endValue = currentYearSnapshots[0].value;
        
        const previousYearSnapshots = snapshotsByYear[previousYear].sort((a, b) => new Date(b.date) - new Date(a.date));
        const startValue = previousYearSnapshots[0].value;
        
        const gainAmount = endValue - startValue;
        const gainPercent = (gainAmount / startValue) * 100;
        
        yoyData.push({
          year: currentYear,
          gainAmount: gainAmount,
          gainPercent: gainPercent
        });
      }

      if (yoyData.length === 0) return;

      const ctx = yoyChartRef.current.getContext('2d');
      
      // Destroy existing chart
      if (yoyChartInstance.current) {
        yoyChartInstance.current.destroy();
      }

      // Create new chart
      yoyChartInstance.current = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: yoyData.map(d => d.year.toString()),
          datasets: [
            {
              type: 'line',
              label: 'Gain %',
              data: yoyData.map(d => d.gainPercent),
              borderColor: '#10b981',
              backgroundColor: 'rgba(16, 185, 129, 0.1)',
              borderWidth: 3,
              pointRadius: 5,
              pointBackgroundColor: '#10b981',
              pointBorderColor: '#fff',
              pointBorderWidth: 2,
              tension: 0.3,
              yAxisID: 'y1',
              order: 0
            },
            {
              type: 'bar',
              label: 'Y/Y Gain (PLN)',
              data: yoyData.map(d => d.gainAmount),
              backgroundColor: '#3b82f6',
              borderColor: '#2563eb',
              borderWidth: 1,
              borderRadius: 4,
              yAxisID: 'y',
              order: 1
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          interaction: {
            mode: 'index',
            intersect: false
          },
          scales: {
            y: {
              type: 'linear',
              position: 'left',
              title: {
                display: true,
                text: 'Y/Y Gain (PLN)',
                font: {
                  weight: 'bold'
                }
              },
              ticks: {
                callback: function(value) {
                  return value.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' PLN';
                }
              }
            },
            y1: {
              type: 'linear',
              position: 'right',
              title: {
                display: true,
                text: 'Gain %',
                font: {
                  weight: 'bold'
                }
              },
              ticks: {
                callback: function(value) {
                  return value.toFixed(1) + '%';
                }
              },
              grid: {
                drawOnChartArea: false
              }
            },
            x: {
              title: {
                display: true,
                text: 'Year',
                font: {
                  weight: 'bold'
                }
              }
            }
          },
          plugins: {
            legend: {
              display: true,
              position: 'top'
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const label = context.dataset.label || '';
                  const value = context.parsed.y || 0;
                  if (context.datasetIndex === 1) {
                    // Bar dataset (Y/Y Gain PLN)
                    return label + ': ' + value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' PLN';
                  } else {
                    // Line dataset (Gain %)
                    return label + ': ' + value.toFixed(2) + '%';
                  }
                }
              }
            }
          }
        }
      });
    }

    // Cleanup
    return () => {
      if (yoyChartInstance.current) {
        yoyChartInstance.current.destroy();
      }
    };
  }, [valueSnapshots, activeTab]);

  // Cockpit Asset Allocation pie chart effect (compact, no legend)
  React.useEffect(() => {
    if (activeTab === 'cockpit' && cockpitAssetPieRef.current && assetAllocation.length > 0) {
      const ctx = cockpitAssetPieRef.current.getContext('2d');
      
      if (cockpitAssetPieInstance.current) {
        cockpitAssetPieInstance.current.destroy();
      }

      const totalValue = assetAllocation.reduce((sum, a) => sum + a.value, 0);

      cockpitAssetPieInstance.current = new Chart(ctx, {
        type: 'pie',
        data: {
          labels: assetAllocation.map(a => a.name),
          datasets: [{
            data: assetAllocation.map(a => a.value),
            backgroundColor: assetAllocation.map(a => COLORS[a.name] || '#64748b'),
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        plugins: [ChartDataLabels],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (event, activeElements) => {
            if (activeElements.length > 0) {
              const index = activeElements[0].index;
              const assetType = assetAllocation[index].name;
              setSelectedAssetType(assetType);
            }
          },
          plugins: {
            legend: {
              display: false
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const label = context.label || '';
                  const value = context.parsed || 0;
                  const total = context.dataset.data.reduce((a, b) => a + b, 0);
                  const percentage = ((value / total) * 100).toFixed(1);
                  
                  // Format value as k PLN (rounded)
                  const valueInK = Math.round(value / 1000);
                  const valueText = `${label}: ${valueInK} k PLN`;
                  const percentText = `${percentage}% of portfolio`;
                  
                  return [valueText, percentText];
                }
              }
            },
            datalabels: {
              display: false
            }
          }
        }
      });
    }

    return () => {
      if (cockpitAssetPieInstance.current) {
        cockpitAssetPieInstance.current.destroy();
      }
    };
  }, [assetAllocation, activeTab]);

  // Cockpit Precious Metals pie chart effect (compact, no legend)
  React.useEffect(() => {
    if (activeTab === 'cockpit' && cockpitPmPieRef.current && preciousMetalsAllocation.length > 0) {
      const ctx = cockpitPmPieRef.current.getContext('2d');
      
      if (cockpitPmPieInstance.current) {
        cockpitPmPieInstance.current.destroy();
      }

      const totalValue = preciousMetalsAllocation.reduce((sum, a) => sum + a.value, 0);

      cockpitPmPieInstance.current = new Chart(ctx, {
        type: 'pie',
        data: {
          labels: preciousMetalsAllocation.map(a => a.name),
          datasets: [{
            data: preciousMetalsAllocation.map(a => a.value),
            backgroundColor: preciousMetalsAllocation.map(a => PRECIOUS_METALS_COLORS[a.name] || '#f59e0b'),
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        plugins: [ChartDataLabels],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (event, activeElements) => {
            if (activeElements.length > 0) {
              const index = activeElements[0].index;
              const metalType = preciousMetalsAllocation[index].name;
              setSelectedMetalType(metalType);
            }
          },
          plugins: {
            legend: {
              display: false
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const label = context.label || '';
                  const value = context.parsed || 0;
                  const total = context.dataset.data.reduce((a, b) => a + b, 0);
                  const percentage = ((value / total) * 100).toFixed(1);
                  
                  // Format value as k PLN (rounded)
                  const valueInK = Math.round(value / 1000);
                  const valueText = `${label}: ${valueInK} k PLN`;
                  const percentText = `${percentage}% of precious metals`;
                  
                  return [valueText, percentText];
                }
              }
            },
            datalabels: {
              display: false
            }
          }
        }
      });
    }

    return () => {
      if (cockpitPmPieInstance.current) {
        cockpitPmPieInstance.current.destroy();
      }
    };
  }, [preciousMetalsAllocation, activeTab]);

  // Cockpit Value History chart effect (compact)
  React.useEffect(() => {
    if (activeTab === 'cockpit' && cockpitSnapshotRef.current) {
      // Always destroy existing chart first
      if (cockpitSnapshotInstance.current) {
        cockpitSnapshotInstance.current.destroy();
        cockpitSnapshotInstance.current = null;
      }

      if (displaySnapshots.length >= 2) {
        const ctx = cockpitSnapshotRef.current.getContext('2d');

        const sortedSnapshots = [...displaySnapshots].sort((a, b) => new Date(a.date) - new Date(b.date));

      cockpitSnapshotInstance.current = new Chart(ctx, {
        type: 'line',
        data: {
          labels: sortedSnapshots.map(s => new Date(s.date).toLocaleDateString('pl-PL', { month: 'short', year: '2-digit' })),
          datasets: [{
            label: 'Portfolio Value',
            data: sortedSnapshots.map(s => s.value),
            borderColor: 'rgb(59, 130, 246)',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            fill: true,
            tension: 0.3,
            borderWidth: 2,
            pointRadius: 3,
            pointHoverRadius: 5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: {
            intersect: false,
            mode: 'index'
          },
          plugins: {
            legend: {
              display: false
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  return 'Value: ' + context.parsed.y.toLocaleString('pl-PL', { minimumFractionDigits: 0 }) + ' PLN';
                }
              }
            }
          },
          scales: {
            y: {
              beginAtZero: false,
              ticks: {
                font: { size: 10 },
                callback: function(value) {
                  return (value / 1000).toFixed(0) + 'k';
                }
              },
              grid: {
                color: 'rgba(0, 0, 0, 0.05)'
              }
            },
            x: {
              ticks: {
                font: { size: 10 },
                maxRotation: 45,
                minRotation: 45
              },
              grid: {
                display: false
              }
            }
          }
        }
      });
      }
    }

    return () => {
      if (cockpitSnapshotInstance.current) {
        cockpitSnapshotInstance.current.destroy();
      }
    };
  }, [displaySnapshots, activeTab, demoMode]);

  // Cockpit Y/Y Gain chart effect (compact)
  React.useEffect(() => {
    if (activeTab === 'cockpit' && cockpitYoyRef.current) {
      // Always destroy existing chart first
      if (cockpitYoyInstance.current) {
        cockpitYoyInstance.current.destroy();
        cockpitYoyInstance.current = null;
      }

      const yoyData = [];
      const snapshotsByYear = {};
      
      displaySnapshots.forEach(snapshot => {
        const year = new Date(snapshot.date).getFullYear();
        if (!snapshotsByYear[year]) {
          snapshotsByYear[year] = [];
        }
        snapshotsByYear[year].push(snapshot);
      });

      const years = Object.keys(snapshotsByYear).sort((a, b) => b - a);
      
      years.forEach((year, index) => {
        if (index < years.length - 1) {
          const currentYearSnapshots = snapshotsByYear[year];
          const previousYearSnapshots = snapshotsByYear[years[index + 1]];
          
          const endOfYear = currentYearSnapshots.reduce((latest, snapshot) => {
            return new Date(snapshot.date) > new Date(latest.date) ? snapshot : latest;
          });
          
          const startOfYear = previousYearSnapshots.reduce((latest, snapshot) => {
            return new Date(snapshot.date) > new Date(latest.date) ? snapshot : latest;
          });
          
          const gainAmount = endOfYear.value - startOfYear.value;
          const gainPercent = ((endOfYear.value - startOfYear.value) / startOfYear.value) * 100;
          
          yoyData.push({
            year: parseInt(year),
            gainAmount,
            gainPercent
          });
        }
      });

      if (yoyData.length > 0) {
        const ctx = cockpitYoyRef.current.getContext('2d');

        const sortedYoyData = yoyData.sort((a, b) => a.year - b.year);

        cockpitYoyInstance.current = new Chart(ctx, {
          type: 'bar',
          data: {
            labels: sortedYoyData.map(d => d.year.toString()),
            datasets: [
              {
                type: 'line',
                label: 'Gain %',
                data: sortedYoyData.map(d => d.gainPercent),
                borderColor: 'rgb(249, 115, 22)',
                backgroundColor: 'rgb(249, 115, 22)',
                yAxisID: 'y1',
                tension: 0.3,
                borderWidth: 2,
                pointRadius: 3,
                pointHoverRadius: 5
              },
              {
                label: 'Gain PLN',
                data: sortedYoyData.map(d => d.gainAmount),
                backgroundColor: sortedYoyData.map(d => d.gainAmount >= 0 ? 'rgba(34, 197, 94, 0.7)' : 'rgba(239, 68, 68, 0.7)'),
                borderColor: sortedYoyData.map(d => d.gainAmount >= 0 ? 'rgb(34, 197, 94)' : 'rgb(239, 68, 68)'),
                borderWidth: 1,
                yAxisID: 'y'
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
              intersect: false,
              mode: 'index'
            },
            plugins: {
              legend: {
                display: false
              },
              tooltip: {
                callbacks: {
                  label: function(context) {
                    const label = context.dataset.label || '';
                    const value = context.parsed.y || 0;
                    if (context.datasetIndex === 1) {
                      return label + ': ' + value.toLocaleString('pl-PL', { minimumFractionDigits: 0 }) + ' PLN';
                    } else {
                      return label + ': ' + value.toFixed(1) + '%';
                    }
                  }
                }
              }
            },
            scales: {
              y: {
                type: 'linear',
                position: 'left',
                ticks: {
                  font: { size: 10 },
                  callback: function(value) {
                    return (value / 1000).toFixed(0) + 'k';
                  }
                },
                grid: {
                  color: 'rgba(0, 0, 0, 0.05)'
                }
              },
              y1: {
                type: 'linear',
                position: 'right',
                ticks: {
                  font: { size: 10 },
                  callback: function(value) {
                    return value.toFixed(0) + '%';
                  }
                },
                grid: {
                  display: false
                }
              },
              x: {
                ticks: {
                  font: { size: 10 }
                },
                grid: {
                  display: false
                }
              }
            }
          }
        });
      }
    }

    return () => {
      if (cockpitYoyInstance.current) {
        cockpitYoyInstance.current.destroy();
      }
    };
  }, [displaySnapshots, activeTab, demoMode]);

  return (
    <div className={`min-h-screen transition-colors duration-200 ${theme === 'dark' ? 'app-background' : 'app-background-light'}`}>
      {/* Header */}
      <div className="bg-slate-50 dark:bg-slate-800 shadow-sm border-b border-slate-200 dark:border-slate-700">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 sm:py-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {/* Professional Icon */}
              <div className="relative">
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 dark:from-blue-500 dark:to-indigo-500 flex items-center justify-center shadow-lg transform transition-transform hover:scale-105">
                  <svg className="w-6 h-6 sm:w-7 sm:h-7 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                  </svg>
                </div>
                {/* Subtle pulse animation dot */}
                <div className="absolute -top-1 -right-1 w-3 h-3 bg-green-500 rounded-full border-2 border-slate-50 dark:border-slate-800 animate-pulse"></div>
              </div>
              
              {/* Title and Tagline */}
              <div className="flex flex-col">
                <h1 className="text-xl sm:text-2xl font-bold bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300 bg-clip-text text-transparent leading-tight">
                  Portfolio Manager
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400 font-medium hidden sm:block">
                  Professional Investment Tracking
                </p>
              </div>
            </div>
            
            {/* Daily Quote Section */}
            {!quoteLoading && dailyQuote && (
              <div className="hidden lg:flex flex-1 justify-center items-center px-8">
                <div className="max-w-md text-center">
                  <div className="relative">
                    <svg className="absolute -left-2 -top-2 w-6 h-6 text-blue-400 dark:text-blue-500 opacity-50" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M14.017 21v-7.391c0-5.704 3.731-9.57 8.983-10.609l.995 2.151c-2.432.917-3.995 3.638-3.995 5.849h4v10h-9.983zm-14.017 0v-7.391c0-5.704 3.748-9.57 9-10.609l.996 2.151c-2.433.917-3.996 3.638-3.996 5.849h3.983v10h-9.983z" />
                    </svg>
                    <p className="text-sm italic text-slate-700 dark:text-slate-300 leading-relaxed">
                      {dailyQuote.content}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-medium">
                      — {dailyQuote.author}
                    </p>
                  </div>
                </div>
              </div>
            )}
            
            <div className="flex items-center gap-2">
              {/* Settings Button */}
              <button
                onClick={() => setSettingsOpen(!settingsOpen)}
                className="flex items-center gap-2 px-3 sm:px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors text-sm min-h-[44px]"
                title="Settings"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span className="hidden sm:inline">Settings</span>
              </button>
            </div>
          </div>
        </div>
      </div>
      
      {/* Settings Panel Dropdown */}
      {settingsOpen && (
        <>
          {/* Backdrop */}
          <div 
            className="fixed inset-0 bg-black/20 dark:bg-black/40 z-40"
            onClick={() => setSettingsOpen(false)}
          />
          
          {/* Settings Panel */}
          <div className="fixed top-16 right-4 w-80 bg-white dark:bg-slate-800 rounded-lg shadow-2xl border border-slate-200 dark:border-slate-700 z-50 overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-500 dark:to-indigo-500 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <h3 className="text-white font-bold text-sm">Settings</h3>
              </div>
              <button
                onClick={() => setSettingsOpen(false)}
                className="text-white hover:text-blue-100 transition-colors"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            {/* Settings Content */}
            <div className="p-4 space-y-3">
              {/* Appearance Section */}
              <div>
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Appearance</h4>
                <button
                  onClick={() => {
                    toggleTheme();
                    setSettingsOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 dark:bg-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-600 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">{theme === 'dark' ? '☀️' : '🌙'}</span>
                    <div className="text-left">
                      <div className="text-sm font-medium text-slate-900 dark:text-white">Theme</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}</div>
                    </div>
                  </div>
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
              
              {/* Demo Mode Section */}
              <div>
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Data</h4>
                <button
                  onClick={() => {
                    toggleDemoMode();
                    setSettingsOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-lg transition-colors ${
                    demoMode 
                      ? 'bg-purple-50 dark:bg-purple-900/20 border-2 border-purple-200 dark:border-purple-700' 
                      : 'bg-slate-50 dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">{demoMode ? '🎭' : '🎲'}</span>
                    <div className="text-left">
                      <div className="text-sm font-medium text-slate-900 dark:text-white">Demo Mode</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{demoMode ? 'Using sample data' : 'Using your data'}</div>
                    </div>
                  </div>
                  <div className={`px-2 py-1 rounded text-xs font-medium ${
                    demoMode 
                      ? 'bg-purple-200 dark:bg-purple-700 text-purple-800 dark:text-purple-200' 
                      : 'bg-slate-200 dark:bg-slate-600 text-slate-600 dark:text-slate-300'
                  }`}>
                    {demoMode ? 'ON' : 'OFF'}
                  </div>
                </button>
              </div>
              
              {/* Cloud Sync Section */}
              <div>
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Cloud Storage</h4>
                <button
                  onClick={() => {
                    if (!user && !useCloudSync) {
                      setShowAuthModal(true);
                      setSettingsOpen(false);
                    } else {
                      toggleCloudSync();
                    }
                  }}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-lg transition-colors ${
                    useCloudSync 
                      ? 'bg-blue-50 dark:bg-blue-900/20 border-2 border-blue-200 dark:border-blue-700' 
                      : 'bg-slate-50 dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">{useCloudSync ? '☁️' : '💾'}</span>
                    <div className="text-left">
                      <div className="text-sm font-medium text-slate-900 dark:text-white">Cloud Sync</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {useCloudSync ? (user ? 'Syncing to cloud' : 'Login required') : 'Using local storage'}
                      </div>
                    </div>
                  </div>
                  <div className={`px-2 py-1 rounded text-xs font-medium ${
                    useCloudSync 
                      ? 'bg-blue-200 dark:bg-blue-700 text-blue-800 dark:text-blue-200' 
                      : 'bg-slate-200 dark:bg-slate-600 text-slate-600 dark:text-slate-300'
                  }`}>
                    {useCloudSync ? 'ON' : 'OFF'}
                  </div>
                </button>
                
                {useCloudSync && user && (
                  <>
                    <button
                      onClick={() => {
                        setSettingsOpen(false);
                        migrateToCloud();
                      }}
                      className="w-full mt-2 flex items-center gap-3 px-4 py-3 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 rounded-lg hover:bg-green-100 dark:hover:bg-green-900/30 transition-colors"
                    >
                      <span className="text-xl">⬆️</span>
                      <div className="text-left flex-1">
                        <div className="text-sm font-medium">Import to Cloud</div>
                        <div className="text-xs opacity-75">Replace cloud with localStorage</div>
                      </div>
                    </button>
                    
                    <button
                      onClick={() => {
                        debugLocalStorage();
                        const counts = {
                          positions: JSON.parse(localStorage.getItem('portfolio_positions') || '[]').length,
                          snapshots: JSON.parse(localStorage.getItem('portfolio_snapshots') || '[]').length,
                          calendar: JSON.parse(localStorage.getItem('portfolio_calendar_items') || '[]').length,
                          watchlist: JSON.parse(localStorage.getItem('watchlist') || '[]').length,
                          accounts: JSON.parse(localStorage.getItem('portfolio_accounts') || '[]').length,
                          chat: JSON.parse(localStorage.getItem('portfolio_chat_messages') || '[]').length
                        };
                        alert(`localStorage Contents:

📊 Positions: ${counts.positions}
📈 Snapshots: ${counts.snapshots}
📅 Calendar: ${counts.calendar}
👁️ Watchlist: ${counts.watchlist}
🏦 Accounts: ${counts.accounts}
💬 Chat: ${counts.chat}

Total: ${Object.values(counts).reduce((a,b) => a+b, 0)} items

Check console (F12) for details.`);
                      }}
                      className="w-full mt-2 flex items-center gap-3 px-4 py-3 bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/30 transition-colors"
                    >
                      <span className="text-xl">🔍</span>
                      <div className="text-left flex-1">
                        <div className="text-sm font-medium">Debug localStorage</div>
                        <div className="text-xs opacity-75">Check what data you have</div>
                      </div>
                    </button>
                    
                    <button
                      onClick={async () => {
                        setSettingsOpen(false);
                        if (confirm('Load data from cloud? This will replace your current data with cloud data.')) {
                          await loadAllDataFromCloud();
                          alert('✅ Data loaded from cloud successfully!');
                        }
                      }}
                      className="w-full mt-2 flex items-center gap-3 px-4 py-3 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
                    >
                      <span className="text-xl">⬇️</span>
                      <div className="text-left flex-1">
                        <div className="text-sm font-medium">Load from Cloud</div>
                        <div className="text-xs opacity-75">Download cloud data</div>
                      </div>
                    </button>
                  </>
                )}
                
                {useCloudSync && (
                  <div className="mt-2 px-4 py-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                    <div className="flex items-center gap-2 text-xs text-blue-700 dark:text-blue-300">
                      <span>👤</span>
                      {user ? (
                        <>
                          <span className="font-medium">{user.email}</span>
                          <button
                            onClick={() => {
                              handleLogout();
                              setSettingsOpen(false);
                            }}
                            className="ml-auto text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            Logout
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => {
                            setShowAuthModal(true);
                            setSettingsOpen(false);
                          }}
                          className="font-medium hover:underline"
                        >
                          Login to enable sync
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              
              {/* Data Management Section */}
              <div>
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Data Management</h4>
                <div className="space-y-2">
                  <button
                    onClick={() => {
                      exportData();
                      setSettingsOpen(false);
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
                  >
                    <span className="text-xl">📥</span>
                    <div className="text-left flex-1">
                      <div className="text-sm font-medium">Export Data</div>
                      <div className="text-xs opacity-75">Full JSON backup · more in Settings</div>
                    </div>
                  </button>
                  
                  <label className="w-full flex items-center gap-3 px-4 py-3 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 rounded-lg hover:bg-green-100 dark:hover:bg-green-900/30 transition-colors cursor-pointer">
                    <span className="text-xl">📤</span>
                    <div className="text-left flex-1">
                      <div className="text-sm font-medium">Import Data</div>
                      <div className="text-xs opacity-75">Restore from JSON file (with preview)</div>
                    </div>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => {
                        importData(e);
                        setSettingsOpen(false);
                      }}
                      className="hidden"
                    />
                  </label>
                  
                  <button
                    onClick={() => {
                      setSettingsOpen(false);
                      clearAllData();
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
                  >
                    <span className="text-xl">🗑️</span>
                    <div className="text-left flex-1">
                      <div className="text-sm font-medium">Clear All Data</div>
                      <div className="text-xs opacity-75">Delete everything</div>
                    </div>
                  </button>
                </div>
              </div>
              
              {/* AI Configuration Section */}
              <div>
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">AI Assistant</h4>
                <button
                  onClick={() => {
                    const currentKey = localStorage.getItem('perplexity_api_key');
                    const newKey = prompt(
                      'Perplexity AI API Key (for AI reports with real-time web search)\n\n' +
                      'Get FREE key at: https://www.perplexity.ai/settings/api\n' +
                      'Free tier: 5 requests/day with live market data\n\n' +
                      'Current key: ' + (currentKey ? '***' + currentKey.slice(-4) : 'Not set') + '\n\n' +
                      'Enter new key (or leave empty to remove):',
                      currentKey || ''
                    );
                    if (newKey === null) return;
                    if (newKey === '') {
                      localStorage.removeItem('perplexity_api_key');
                      alert('API key removed');
                    } else {
                      localStorage.setItem('perplexity_api_key', newKey);
                      alert('Perplexity API key saved!\n\nYou can now generate reports with real-time market data.');
                    }
                    setSettingsOpen(false);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/30 transition-colors"
                >
                  <span className="text-xl">🔑</span>
                  <div className="text-left flex-1">
                    <div className="text-sm font-medium">API Configuration</div>
                    <div className="text-xs opacity-75">Perplexity AI key</div>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Navigation Tabs */}
      <div className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto">
          {/* Desktop Tabs - Hidden on mobile */}
          <div className="hidden md:flex gap-2 px-4 sm:px-6">
            {['cockpit', 'dashboard', 'market', 'positions', 'watchlist', 'dividends', 'earnings', 'calendar', 'tracker', 'accounts', 'settings'].map(tab => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`py-4 px-4 font-medium capitalize border-b-2 transition-colors whitespace-nowrap min-h-[44px] ${
                  activeTab === tab
                    ? 'border-blue-600 dark:border-blue-400 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab === 'tracker' ? 'Value Tracker' : tab === 'accounts' ? 'My Accounts' : tab === 'market' ? 'Market Board' : tab === 'dashboard' ? 'My Assets' : tab}
              </button>
            ))}
          </div>

          {/* Mobile Tabs - Scrollable with icons */}
          <div className="md:hidden overflow-x-auto scrollbar-hide">
            <div className="flex gap-1 px-2 py-2 min-w-max">
              {[
                { id: 'cockpit', icon: '🎯', label: 'Cockpit' },
                { id: 'dashboard', icon: '📊', label: 'My Assets' },
                { id: 'market', icon: '🧭', label: 'Market' },
                { id: 'positions', icon: '💼', label: 'Positions' },
                { id: 'watchlist', icon: '👁️', label: 'Watchlist' },
                { id: 'dividends', icon: '💰', label: 'Dividends' },
                { id: 'earnings', icon: '📈', label: 'Earnings' },
                { id: 'calendar', icon: '📅', label: 'Calendar' },
                { id: 'tracker', icon: '📉', label: 'Tracker' },
                { id: 'accounts', icon: '🏦', label: 'Accounts' },
                { id: 'settings', icon: '⚙️', label: 'Settings' }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-1 py-2 px-3 rounded-lg transition-all min-w-[70px] min-h-[60px] ${
                    activeTab === tab.id
                      ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <span className="text-xl">{tab.icon}</span>
                  <span className="text-[10px] font-medium leading-tight text-center">{tab.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Add scroll indicator hint for mobile */}
      <style>{`
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}</style>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Cockpit Tab */}
        {activeTab === 'cockpit' && (
          <div className="space-y-4">
            {/* Header */}
            <div>
              <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Cockpit</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Quick overview of your portfolio at a glance</p>
            </div>

            {/* Currency review (one-time, after multi-currency support) */}
            {renderCurrencyReview()}

            {/* Backup reminder */}
            {!demoMode && !backupReminderDismissed && positions.length > 0 && (daysSinceBackup === null || daysSinceBackup > 30) && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-200">
                <span className="text-xs sm:text-sm">
                  💾 {lastBackupAt ? `Your last full backup was ${daysSinceBackup} days ago.` : "You haven't made a full backup yet."} It takes one click.
                </span>
                <div className="flex gap-2 flex-shrink-0">
                  <button
                    onClick={() => exportData()}
                    className="px-3 py-1 text-xs font-medium rounded bg-amber-600 text-white hover:bg-amber-700 transition-colors"
                  >
                    Back up now
                  </button>
                  <button
                    onClick={() => setBackupReminderDismissed(true)}
                    className="px-3 py-1 text-xs font-medium rounded text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                  >
                    Later
                  </button>
                </div>
              </div>
            )}


            {/* Top Panels Row - Two Separate Panels */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              
              {/* Portfolio Panel (Total Value + CAGR) - 2 columns */}
              <div className="lg:col-span-2 bg-blue-50/80 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 backdrop-blur-sm">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  
                  {/* Total Value */}
                  <div className="flex items-start gap-3">
                    <span className="text-blue-600 dark:text-blue-400 text-xl">💰</span>
                    <div className="flex-1">
                      <div className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">
                        <strong>Total Portfolio Value</strong>
                      </div>
                      <div className="text-3xl font-bold text-blue-600 dark:text-blue-400">
                        {metrics.totalValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                      </div>
                      <div className="flex items-center gap-2 mt-2">
                        <span className={`text-sm font-semibold ${metrics.change24hPercent >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                          {metrics.change24hPercent >= 0 ? '▲' : '▼'} {Math.abs(metrics.change24hPercent).toFixed(2)}% (24h)
                        </span>
                        <span className={`text-xs ${metrics.change24h >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                          {metrics.change24h >= 0 ? '+' : ''}{metrics.change24h.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                        </span>
                      </div>
                    {displayPositions.length > 0 && (
                      <button
                        onClick={() => {
                          setActiveTab('dashboard');
                          setTaxViewOpen(true);
                          setTimeout(() => {
                            const el = document.getElementById('tax-view');
                            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }, 150);
                        }}
                        className="block text-left text-xs text-blue-800 dark:text-blue-200 mt-2 hover:underline"
                        title="Estimated Belka tax if you sold everything today · open the Tax View in My Assets"
                      >
                        🧾 After tax if sold today: <strong className="tabular-nums">{formatPLN(taxView.netValue)}</strong>
                        <span className="text-blue-700/80 dark:text-blue-300/80"> · tax {taxView.totalTax > 0 ? '−' : ''}{formatPLN(taxView.totalTax)} →</span>
                      </button>
                    )}
                      <div className="text-xs text-blue-700 dark:text-blue-300 mt-2">
                        {currenciesInUse.length > 1 ? 'Exchange Rates' : 'Exchange Rate'}: {ratesLine}
                      </div>
                    </div>
                  </div>

                  {/* CAGR */}
                  {(() => {
                    if (displaySnapshots.length < 2) {
                      return (
                        <div className="flex items-start gap-3">
                          <span className="text-blue-600 dark:text-blue-400 text-xl">📈</span>
                          <div className="flex-1">
                            <div className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">
                              <strong>CAGR</strong>
                            </div>
                            <div className="text-3xl font-bold text-blue-600 dark:text-blue-400">-</div>
                            <div className="text-xs text-blue-700 dark:text-blue-300 mt-2">Need more snapshots</div>
                          </div>
                        </div>
                      );
                    }

                    const sortedSnapshots = [...valueSnapshots].sort((a, b) => new Date(a.date) - new Date(b.date));
                    const oldestSnapshot = sortedSnapshots[0];
                    const newestSnapshot = sortedSnapshots[sortedSnapshots.length - 1];
                    
                    const startDate = new Date(oldestSnapshot.date);
                    const endDate = new Date(newestSnapshot.date);
                    const startValue = oldestSnapshot.value;
                    const endValue = newestSnapshot.value;
                    
                    const timeDiffMs = endDate - startDate;
                    const timeDiffDays = timeDiffMs / (1000 * 60 * 60 * 24);
                    const timeDiffYears = timeDiffDays / 365.25;
                    
                    if (timeDiffDays < 30) {
                      return (
                        <div className="flex items-start gap-3">
                          <span className="text-blue-600 dark:text-blue-400 text-xl">📈</span>
                          <div className="flex-1">
                            <div className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">
                              <strong>CAGR</strong>
                            </div>
                            <div className="text-3xl font-bold text-blue-600 dark:text-blue-400">-</div>
                            <div className="text-xs text-blue-700 dark:text-blue-300 mt-2">Need 30+ days of data</div>
                          </div>
                        </div>
                      );
                    }
                    
                    const cagr = Math.pow(endValue / startValue, 1 / timeDiffYears) - 1;
                    const cagrPercent = cagr * 100;
                    
                    return (
                      <div className="flex items-start gap-3">
                        <span className="text-blue-600 dark:text-blue-400 text-xl">📈</span>
                        <div className="flex-1">
                          <div className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">
                            <strong>Compound Annual Growth Rate</strong>
                          </div>
                          <div className={`text-3xl font-bold ${cagrPercent >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                            {cagrPercent >= 0 ? '+' : ''}{cagrPercent.toFixed(2)}%
                          </div>
                          <div className="text-xs text-blue-700 dark:text-blue-300 mt-2">
                            Over {timeDiffYears.toFixed(1)} years
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                  
                </div>
              </div>

              {/* Gold & Silver Futures Panel - Same Blue Theme - 1 column */}
              <div className="lg:col-span-1 bg-blue-50/80 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 backdrop-blur-sm">
                <div className="flex items-start gap-3">
                  <span className="text-amber-600 dark:text-amber-400 text-xl">🥇</span>
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-sm font-medium text-blue-800 dark:text-blue-200">
                        <strong>Gold & Silver Futures</strong>
                      </div>
                      <button
                        onClick={fetchFuturesPrices}
                        disabled={loadingFutures}
                        className="text-xs px-2 py-1 bg-amber-600 dark:bg-amber-700 text-white rounded hover:bg-amber-700 dark:hover:bg-amber-600 transition-colors disabled:opacity-50"
                        title="Refresh Futures Prices"
                      >
                        {loadingFutures ? '⏳' : '🔄'}
                      </button>
                    </div>
                    
                    {futuresPrices.gold ? (
                      <>
                        <div className="mb-3">
                          <div className="flex items-baseline gap-2">
                            <span className="text-xs text-blue-700 dark:text-blue-300">Gold (GC=F):</span>
                            <span className="text-xl font-bold text-amber-600 dark:text-amber-400">
                              ${futuresPrices.gold.toFixed(2)}
                            </span>
                            <span className={`text-xs font-semibold ${futuresPrices.goldChange >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                              {futuresPrices.goldChange >= 0 ? '▲' : '▼'} {Math.abs(futuresPrices.goldChange).toFixed(2)}%
                            </span>
                          </div>
                        </div>
                        <div className="mb-2">
                          <div className="flex items-baseline gap-2">
                            <span className="text-xs text-blue-700 dark:text-blue-300">Silver (SI=F):</span>
                            <span className="text-xl font-bold text-slate-500 dark:text-slate-300">
                              ${futuresPrices.silver.toFixed(2)}
                            </span>
                            <span className={`text-xs font-semibold ${futuresPrices.silverChange >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                              {futuresPrices.silverChange >= 0 ? '▲' : '▼'} {Math.abs(futuresPrices.silverChange).toFixed(2)}%
                            </span>
                          </div>
                        </div>
                        {futuresPrices.lastUpdated && (
                          <div className="text-[10px] text-blue-600 dark:text-blue-400 mt-2">
                            Updated: {new Date(futuresPrices.lastUpdated).toLocaleTimeString()}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-sm text-blue-700 dark:text-blue-300">
                        Click refresh to load live prices
                      </div>
                    )}
                  </div>
                </div>
              </div>
              
            </div>

            {/* Charts Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              {/* Asset Allocation - Compact */}
              {assetAllocation.length > 0 && (
                <div className="lg:col-span-2 bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Asset Allocation</h3>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">💡 Click to view positions</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 sm:gap-2 sm:h-[220px]">
                    {/* Pie Chart - 2/5 of space */}
                    <div className="sm:col-span-2 flex items-center justify-center">
                      <div className="w-44 h-44 sm:w-full sm:h-full sm:max-w-[200px] sm:max-h-[200px]">
                        <canvas ref={cockpitAssetPieRef}></canvas>
                      </div>
                    </div>
                    {/* Custom Legend - fixed columns: name | value | share | 24h change - 3/5 of space */}
                    <div className="sm:col-span-3 space-y-1 sm:space-y-0.5 flex flex-col justify-center">
                      {assetAllocation.map((asset) => {
                        const percentage = (asset.value / metrics.totalValue) * 100;
                        const displayValue = asset.value >= 1000 
                          ? (asset.value / 1000).toFixed(0) + 'k' 
                          : asset.value.toFixed(0);
                        return (
                          <div 
                            key={asset.name}
                            onClick={() => setSelectedAssetType(asset.name)}
                            className="grid grid-cols-[minmax(0,1fr)_3rem_3.25rem_4.5rem] sm:grid-cols-[minmax(0,1fr)_2.25rem_2.75rem_3.5rem] items-center gap-x-1.5 sm:gap-x-1 px-2.5 sm:px-1.5 py-2 sm:py-0.5 bg-white dark:bg-slate-700 rounded cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-600 transition-colors group"
                            title={`Click to see all ${asset.name} positions`}
                          >
                            {/* Column 1: name (flexible, truncates) */}
                            <div className="flex items-center gap-1 min-w-0">
                              <div
                                className="w-3 h-3 sm:w-2.5 sm:h-2.5 rounded-full flex-shrink-0 group-hover:scale-110 transition-transform"
                                style={{ backgroundColor: COLORS[asset.name] || '#64748b' }}
                              ></div>
                              <span className="text-sm sm:text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate">
                                {asset.name}
                              </span>
                            </div>
                            {/* Column 2: value */}
                            <span className="text-sm sm:text-[11px] font-bold text-slate-900 dark:text-slate-50 text-right whitespace-nowrap tabular-nums">
                              {displayValue}
                            </span>
                            {/* Column 3: share of portfolio */}
                            <span className="text-xs sm:text-[10px] text-slate-500 dark:text-slate-400 text-right whitespace-nowrap tabular-nums">
                              {percentage.toFixed(1)}%
                            </span>
                            {/* Column 4: 24h change */}
                            <span
                              className={`text-xs sm:text-[10px] font-semibold text-right whitespace-nowrap tabular-nums ${asset.change24h > 0 ? 'text-green-600 dark:text-green-400' : asset.change24h < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'}`}
                              title="Change in last 24 hours"
                            >
                              {asset.change24h > 0 ? '▲' : asset.change24h < 0 ? '▼' : ''}{asset.change24h > 0 ? '+' : ''}{asset.change24h.toFixed(2)}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Precious Metals - Compact */}
              {preciousMetalsAllocation.length > 0 && (
                <div className="lg:col-span-2 bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Precious Metals</h3>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">💡 Click to view positions</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 sm:gap-2 sm:h-[220px]">
                    {/* Pie Chart - 2/5 of space */}
                    <div className="sm:col-span-2 flex items-center justify-center">
                      <div className="w-44 h-44 sm:w-full sm:h-full sm:max-w-[200px] sm:max-h-[200px]">
                        <canvas ref={cockpitPmPieRef}></canvas>
                      </div>
                    </div>
                    {/* Custom Legend - fixed columns: name | value | share | 24h change - 3/5 of space */}
                    <div className="sm:col-span-3 space-y-1 sm:space-y-0.5 flex flex-col justify-center">
                      {preciousMetalsAllocation.map((metal) => {
                        const totalPM = preciousMetalsAllocation.reduce((sum, m) => sum + m.value, 0);
                        const percentage = (metal.value / totalPM) * 100;
                        const displayValue = metal.value >= 1000 
                          ? (metal.value / 1000).toFixed(0) + 'k' 
                          : metal.value.toFixed(0);
                        return (
                          <div 
                            key={metal.name}
                            onClick={() => setSelectedMetalType(metal.name)}
                            className="grid grid-cols-[minmax(0,1fr)_3rem_3.25rem_4.5rem] sm:grid-cols-[minmax(0,1fr)_2.25rem_2.75rem_3.5rem] items-center gap-x-1.5 sm:gap-x-1 px-2.5 sm:px-1.5 py-2 sm:py-0.5 bg-white dark:bg-slate-700 rounded cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-600 transition-colors group"
                            title={`Click to see all ${metal.name} positions`}
                          >
                            {/* Column 1: name (flexible, truncates) */}
                            <div className="flex items-center gap-1 min-w-0">
                              <div
                                className="w-3 h-3 sm:w-2.5 sm:h-2.5 rounded-full flex-shrink-0 group-hover:scale-110 transition-transform"
                                style={{ backgroundColor: PRECIOUS_METALS_COLORS[metal.name] || '#f59e0b' }}
                              ></div>
                              <span className="text-sm sm:text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate">
                                {metal.name}
                              </span>
                            </div>
                            {/* Column 2: value */}
                            <span className="text-sm sm:text-[11px] font-bold text-slate-900 dark:text-slate-50 text-right whitespace-nowrap tabular-nums">
                              {displayValue}
                            </span>
                            {/* Column 3: share of precious metals */}
                            <span className="text-xs sm:text-[10px] text-slate-500 dark:text-slate-400 text-right whitespace-nowrap tabular-nums">
                              {percentage.toFixed(1)}%
                            </span>
                            {/* Column 4: 24h change */}
                            <span
                              className={`text-xs sm:text-[10px] font-semibold text-right whitespace-nowrap tabular-nums ${metal.change24h > 0 ? 'text-green-600 dark:text-green-400' : metal.change24h < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'}`}
                              title="Change in last 24 hours"
                            >
                              {metal.change24h > 0 ? '▲' : metal.change24h < 0 ? '▼' : ''}{metal.change24h > 0 ? '+' : ''}{metal.change24h.toFixed(2)}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Value History Chart - Compact */}
              {displaySnapshots.length >= 2 && (
                <div className="lg:col-span-2 bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700">
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 mb-3">Value History</h3>
                  <div className="w-full" style={{ height: '220px' }}>
                    <canvas ref={cockpitSnapshotRef}></canvas>
                  </div>
                </div>
              )}

              {/* Y/Y Gain Chart - Compact */}
              {(() => {
                const yoyData = [];
                const snapshotsByYear = {};
                
                displaySnapshots.forEach(snapshot => {
                  const year = new Date(snapshot.date).getFullYear();
                  if (!snapshotsByYear[year]) {
                    snapshotsByYear[year] = [];
                  }
                  snapshotsByYear[year].push(snapshot);
                });

                const years = Object.keys(snapshotsByYear).sort((a, b) => b - a);
                
                years.forEach((year, index) => {
                  if (index < years.length - 1) {
                    const currentYearSnapshots = snapshotsByYear[year];
                    const previousYearSnapshots = snapshotsByYear[years[index + 1]];
                    
                    const endOfYear = currentYearSnapshots.reduce((latest, snapshot) => {
                      return new Date(snapshot.date) > new Date(latest.date) ? snapshot : latest;
                    });
                    
                    const startOfYear = previousYearSnapshots.reduce((latest, snapshot) => {
                      return new Date(snapshot.date) > new Date(latest.date) ? snapshot : latest;
                    });
                    
                    const gainAmount = endOfYear.value - startOfYear.value;
                    const gainPercent = ((endOfYear.value - startOfYear.value) / startOfYear.value) * 100;
                    
                    yoyData.push({
                      year: parseInt(year),
                      start: startOfYear.value,
                      end: endOfYear.value,
                      gainAmount,
                      gainPercent
                    });
                  }
                });

                if (yoyData.length === 0) return null;

                return (
                  <div className="lg:col-span-1 bg-slate-50/80 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700 backdrop-blur-sm">
                    <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 mb-3">Year-over-Year Gain</h3>
                    <div className="w-full" style={{ height: '220px' }}>
                      <canvas ref={cockpitYoyRef}></canvas>
                    </div>
                  </div>
                );
              })()}

              {/* Upcoming Dividends - Compact */}
              <div className="lg:col-span-1 bg-slate-50/80 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700 backdrop-blur-sm">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Upcoming Dividends</h3>
                  <button
                    onClick={fetchDividends}
                    disabled={loadingDividends}
                    className="text-xs px-2 py-1 bg-green-600 dark:bg-green-700 text-white rounded hover:bg-green-700 dark:hover:bg-green-600 transition-colors disabled:opacity-50"
                    title="Refresh Dividends"
                  >
                    {loadingDividends ? '⏳' : '🔄'}
                  </button>
                </div>
                <div style={{ minHeight: '220px' }}>
                  {(() => {
                    const today = new Date();
                    const next90Days = new Date();
                    next90Days.setDate(today.getDate() + 90);
                    
                    // Collect all upcoming dividends
                    const upcomingDividends = [];
                    Object.entries(displayDividendData).forEach(([symbol, data]) => {
                      if (data.nextDividend) {
                        const exDate = new Date(data.nextDividend.exDividendDate);
                        if (exDate >= today && exDate <= next90Days) {
                          const position = displayPositions.find(p => p.symbol === symbol);
                          upcomingDividends.push({
                            symbol,
                            position,
                            dividend: data.nextDividend,
                            exDate,
                            estimatedPayout: (data.nextDividend.amount || 0) * (position?.quantity || 0)
                          });
                        }
                      }
                    });
                    
                    // Sort by ex-dividend date and take top 4
                    upcomingDividends.sort((a, b) => a.exDate - b.exDate);
                    const topDividends = upcomingDividends.slice(0, 4);
                    
                    if (topDividends.length === 0) {
                      return (
                        <div className="flex flex-col items-center justify-center text-slate-500 dark:text-slate-400" style={{ minHeight: '220px' }}>
                          <div className="text-3xl mb-2">💰</div>
                          <div className="text-xs text-center">No upcoming dividends</div>
                          <div className="text-[10px] text-center mt-1">Click refresh button above</div>
                        </div>
                      );
                    }
                    
                    return (
                      <div className="space-y-2">
                        {/* Individual Dividends - Top 4 Only */}
                        {topDividends.map((item, idx) => (
                          <div key={idx} className="p-2 bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{item.symbol}</div>
                                <div className="text-[10px] text-slate-600 dark:text-slate-400">{item.dividend.exDividendDate}</div>
                              </div>
                              <div className="text-right">
                                <div className="text-xs font-bold text-green-600 dark:text-green-400">{toPLN(item.estimatedPayout, item.position || 'USD').toFixed(2)} PLN</div>
                                <div className="text-[9px] text-slate-500 dark:text-slate-400">{item.position?.quantity} × {toPLN(item.dividend.amount, item.position || 'USD').toFixed(2)} PLN</div>
                              </div>
                            </div>
                          </div>
                        ))}
                        {upcomingDividends.length > 4 && (
                          <div className="text-center pt-1">
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              +{upcomingDividends.length - 4} more in Dividends tab
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Performance Rankings */}
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-4">
              {/* Top Performers */}
              {(() => {
                const positionsWithChange = displayPositions
                  .filter(pos => {
                    const priceInfo = displayPriceData[pos.symbol];
                    return priceInfo && priceInfo.change24h !== undefined && !isValueOnly(pos);
                  })
                  .map(pos => ({
                    ...pos,
                    change24h: displayPriceData[pos.symbol].change24h,
                    valueNative: pos.quantity * pos.currentPrice,
                    isPLN: getCurrency(pos) === 'PLN'
                  }))
                  // Group positions with the same symbol into one row with aggregated value
                  .reduce((acc, pos) => {
                    const key = pos.symbol && pos.symbol !== '-' ? pos.symbol : `id-${pos.id}`;
                    const existing = acc.find(p => p._groupKey === key);
                    if (existing) {
                      const totalQty = (Number(existing.quantity) || 0) + (Number(pos.quantity) || 0);
                      existing.avgPrice = totalQty
                        ? ((Number(existing.avgPrice) || 0) * (Number(existing.quantity) || 0) + (Number(pos.avgPrice) || 0) * (Number(pos.quantity) || 0)) / totalQty
                        : existing.avgPrice;
                      existing.quantity = totalQty;
                      existing.valueNative += pos.valueNative;
                      existing.tags = [...new Set([...(existing.tags || []), ...(pos.tags || [])])];
                    } else {
                      acc.push({ ...pos, _groupKey: key });
                    }
                    return acc;
                  }, [])
                  .sort((a, b) => b.change24h - a.change24h)
                  .slice(0, 5);

                if (positionsWithChange.length === 0) return null;

                return (
                  <div className="bg-slate-50/80 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700 backdrop-blur-sm">
                    <div className="flex items-center gap-2 mb-3">
                      <span className="text-lg">🚀</span>
                      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Top Performers</h3>
                      <span className="text-xs text-slate-500 dark:text-slate-400">(24h)</span>
                    </div>
                    <p className="text-[10px] text-blue-600 dark:text-blue-400 mb-2 font-medium">💡 Click any position for AI analysis</p>
                    <div className="space-y-2">
                      {positionsWithChange.map((pos, index) => {
                        const valuePLN = toPLN(pos.valueNative, pos);
                        
                        // Create tooltip content
                        const tooltipContent = [
                          `${pos.name || pos.symbol}`,
                          `${pos.type}${pos.subType ? ` (${pos.subType})` : ''}`,
                          `${valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} PLN`
                        ];
                        
                        return (
                          <div 
                            key={pos.id} 
                            onClick={() => analyzePosition(pos)}
                            onMouseEnter={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              showTooltip(tooltipContent, rect.left + rect.width / 2, rect.top - 10);
                            }}
                            onMouseMove={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              updateTooltipPosition(rect.left + rect.width / 2, rect.top - 10);
                            }}
                            onMouseLeave={() => {
                              hideTooltip();
                            }}
                            className="flex items-center justify-between p-2 bg-white dark:bg-slate-700 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors cursor-pointer group"
                          >
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <span className="text-xs font-bold text-slate-400 dark:text-slate-500 w-4">#{index + 1}</span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 mb-0.5">
                                  <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400">
                                    {pos.symbol || pos.name}
                                  </div>
                                  {pos.symbol && pos.symbol !== '-' && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedStockSymbol(pos.symbol);
                                        setStockNewsPanelOpen(true);
                                        fetchStockNews(pos.symbol);
                                      }}
                                      className="p-1 rounded hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors flex-shrink-0"
                                      title={`View news for ${pos.symbol}`}
                                    >
                                      <svg className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                                      </svg>
                                    </button>
                                  )}
                                  {pos.tags && pos.tags.length > 0 && (
                                    <div className="flex gap-1">
                                      {pos.tags.slice(0, 2).map(tag => (
                                        <span 
                                          key={tag}
                                          className="px-1.5 py-0.5 text-[10px] rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 font-medium"
                                        >
                                          {tag}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} PLN
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 ml-2">
                              <div className="text-right">
                                <div className={`text-sm font-bold ${pos.change24h >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                  {pos.change24h >= 0 ? '+' : ''}{pos.change24h.toFixed(2)}%
                                </div>
                                {pos.currentPrice != null && (
                                  <div className="text-xs text-slate-500 dark:text-slate-400">
                                    {withCurrency(Number(pos.currentPrice).toFixed(2), getCurrency(pos))}
                                  </div>
                                )}
                              </div>
                              <span className="text-green-500">▲</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Underperformers */}
              {(() => {
                const positionsWithChange = displayPositions
                  .filter(pos => {
                    const priceInfo = displayPriceData[pos.symbol];
                    return priceInfo && priceInfo.change24h !== undefined && !isValueOnly(pos);
                  })
                  .map(pos => ({
                    ...pos,
                    change24h: displayPriceData[pos.symbol].change24h,
                    valueNative: pos.quantity * pos.currentPrice,
                    isPLN: getCurrency(pos) === 'PLN'
                  }))
                  // Group positions with the same symbol into one row with aggregated value
                  .reduce((acc, pos) => {
                    const key = pos.symbol && pos.symbol !== '-' ? pos.symbol : `id-${pos.id}`;
                    const existing = acc.find(p => p._groupKey === key);
                    if (existing) {
                      const totalQty = (Number(existing.quantity) || 0) + (Number(pos.quantity) || 0);
                      existing.avgPrice = totalQty
                        ? ((Number(existing.avgPrice) || 0) * (Number(existing.quantity) || 0) + (Number(pos.avgPrice) || 0) * (Number(pos.quantity) || 0)) / totalQty
                        : existing.avgPrice;
                      existing.quantity = totalQty;
                      existing.valueNative += pos.valueNative;
                      existing.tags = [...new Set([...(existing.tags || []), ...(pos.tags || [])])];
                    } else {
                      acc.push({ ...pos, _groupKey: key });
                    }
                    return acc;
                  }, [])
                  .sort((a, b) => a.change24h - b.change24h)
                  .slice(0, 5);

                if (positionsWithChange.length === 0) return null;

                return (
                  <div className="bg-slate-50/80 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700 backdrop-blur-sm">
                    <div className="flex items-center gap-2 mb-3">
                      <span className="text-lg">📉</span>
                      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Underperformers</h3>
                      <span className="text-xs text-slate-500 dark:text-slate-400">(24h)</span>
                    </div>
                    <p className="text-[10px] text-blue-600 dark:text-blue-400 mb-2 font-medium">💡 Click any position for AI analysis</p>
                    <div className="space-y-2">
                      {positionsWithChange.map((pos, index) => {
                        const valuePLN = toPLN(pos.valueNative, pos);
                        
                        // Create tooltip content
                        const tooltipContent = [
                          `${pos.name || pos.symbol}`,
                          `${pos.type}${pos.subType ? ` (${pos.subType})` : ''}`,
                          `${valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} PLN`
                        ];
                        
                        return (
                          <div 
                            key={pos.id} 
                            onClick={() => analyzePosition(pos)}
                            onMouseEnter={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              showTooltip(tooltipContent, rect.left + rect.width / 2, rect.top - 10);
                            }}
                            onMouseMove={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              updateTooltipPosition(rect.left + rect.width / 2, rect.top - 10);
                            }}
                            onMouseLeave={() => {
                              hideTooltip();
                            }}
                            className="flex items-center justify-between p-2 bg-white dark:bg-slate-700 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors cursor-pointer group"
                          >
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <span className="text-xs font-bold text-slate-400 dark:text-slate-500 w-4">#{index + 1}</span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 mb-0.5">
                                  <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400">
                                    {pos.symbol || pos.name}
                                  </div>
                                  {pos.symbol && pos.symbol !== '-' && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedStockSymbol(pos.symbol);
                                        setStockNewsPanelOpen(true);
                                        fetchStockNews(pos.symbol);
                                      }}
                                      className="p-1 rounded hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors flex-shrink-0"
                                      title={`View news for ${pos.symbol}`}
                                    >
                                      <svg className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                                      </svg>
                                    </button>
                                  )}
                                  {pos.tags && pos.tags.length > 0 && (
                                    <div className="flex gap-1">
                                      {pos.tags.slice(0, 2).map(tag => (
                                        <span 
                                          key={tag}
                                          className="px-1.5 py-0.5 text-[10px] rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 font-medium"
                                        >
                                          {tag}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} PLN
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 ml-2">
                              <div className="text-right">
                                <div className={`text-sm font-bold ${pos.change24h >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                  {pos.change24h >= 0 ? '+' : ''}{pos.change24h.toFixed(2)}%
                                </div>
                                {pos.currentPrice != null && (
                                  <div className="text-xs text-slate-500 dark:text-slate-400">
                                    {withCurrency(Number(pos.currentPrice).toFixed(2), getCurrency(pos))}
                                  </div>
                                )}
                              </div>
                              <span className="text-red-500">▼</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Watchlist Top Change */}
              {(() => {
                const watchlistWithChange = displayWatchlist
                  .filter(item => {
                    const priceInfo = displayWatchlistPriceData[item.symbol];
                    return priceInfo && priceInfo.change24h !== undefined;
                  })
                  .map(item => ({
                    ...item,
                    change24h: displayWatchlistPriceData[item.symbol].change24h,
                    absChange: Math.abs(displayWatchlistPriceData[item.symbol].change24h),
                    currentPrice: displayWatchlistPriceData[item.symbol].currentPrice
                  }))
                  // One row per symbol
                  .filter((item, idx, arr) => !item.symbol || item.symbol === '-' || arr.findIndex(i => i.symbol === item.symbol) === idx)
                  .sort((a, b) => b.absChange - a.absChange)
                  .slice(0, 5);

                return (
                  <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">⚡</span>
                        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Watchlist Top Change</h3>
                        <span className="text-xs text-slate-500 dark:text-slate-400">(24h)</span>
                      </div>
                      <button
                        onClick={fetchWatchlistPrices}
                        disabled={loadingWatchlistPrices}
                        className="text-xs px-2 py-1 bg-blue-600 dark:bg-blue-700 text-white rounded hover:bg-blue-700 dark:hover:bg-blue-600 transition-colors disabled:opacity-50"
                        title="Refresh Watchlist Prices"
                      >
                        {loadingWatchlistPrices ? '⏳' : '🔄'}
                      </button>
                    </div>
                    <p className="text-[10px] text-blue-600 dark:text-blue-400 mb-2 font-medium">💡 Click any item for AI analysis</p>
                    {watchlistWithChange.length === 0 ? (
                      <div className="text-center py-8 text-slate-500 dark:text-slate-400">
                        <div className="text-3xl mb-2">👀</div>
                        <div className="text-sm">No watchlist items with prices</div>
                        <div className="text-xs mt-1">Click refresh button above</div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {watchlistWithChange.map((item, index) => {
                          // Create tooltip content
                          const tooltipContent = [
                            `${item.name || item.symbol}`,
                            `${item.type || 'Watchlist Item'}${item.subType ? ` (${item.subType})` : ''}`,
                            `Current: $${item.currentPrice ? item.currentPrice.toFixed(2) : 'N/A'}`
                          ];
                          
                          return (
                            <div 
                              key={item.id} 
                              onClick={() => analyzePosition(item)}
                              onMouseEnter={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                showTooltip(tooltipContent, rect.left + rect.width / 2, rect.top - 10);
                              }}
                              onMouseMove={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                updateTooltipPosition(rect.left + rect.width / 2, rect.top - 10);
                              }}
                              onMouseLeave={() => {
                                hideTooltip();
                              }}
                              className="flex items-center justify-between p-2 bg-white dark:bg-slate-700 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors cursor-pointer group"
                            >
                              <div className="flex items-center gap-2 flex-1 min-w-0">
                                <span className="text-xs font-bold text-slate-400 dark:text-slate-500 w-4">#{index + 1}</span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 mb-0.5">
                                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400">
                                      {item.symbol}
                                    </div>
                                    {item.symbol && item.symbol !== '-' && (
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedStockSymbol(item.symbol);
                                          setStockNewsPanelOpen(true);
                                          fetchStockNews(item.symbol);
                                        }}
                                        className="p-1 rounded hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors flex-shrink-0"
                                        title={`View news for ${item.symbol}`}
                                      >
                                        <svg className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                                        </svg>
                                      </button>
                                    )}
                                    {item.tags && item.tags.length > 0 && (
                                      <div className="flex gap-1">
                                        {item.tags.slice(0, 2).map(tag => (
                                          <span 
                                            key={tag}
                                            className="px-1.5 py-0.5 text-[10px] rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 font-medium"
                                          >
                                            {tag}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400">
                                    {item.name}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 ml-2">
                                <div className="text-right">
                                  <div className={`text-sm font-bold ${item.change24h >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                    {item.change24h >= 0 ? '+' : ''}{item.change24h.toFixed(2)}%
                                  </div>
                                  {item.currentPrice != null && (
                                    <div className="text-xs text-slate-500 dark:text-slate-400">
                                      {withCurrency(Number(item.currentPrice).toFixed(2), item.currency || getCurrency(item))}
                                    </div>
                                  )}
                                </div>
                                <span className={item.change24h >= 0 ? 'text-green-500' : 'text-red-500'}>
                                  {item.change24h >= 0 ? '▲' : '▼'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Market Ratios */}
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-4 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">⚖️</span>
                    <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Market Ratios</h3>
                  </div>
                  <button
                    onClick={fetchRatiosData}
                    disabled={loadingRatios}
                    className="text-xs px-2 py-1 bg-blue-600 dark:bg-blue-700 text-white rounded hover:bg-blue-700 dark:hover:bg-blue-600 transition-colors disabled:opacity-50"
                  >
                    {loadingRatios ? '⏳' : '🔄'}
                  </button>
                </div>
                
                {displayRatiosData.goldSilverRatio ? (
                  <div className="space-y-3">
                    {/* Gold:Silver Ratio */}
                    <div className="p-3 bg-gradient-to-r from-yellow-50 to-slate-50 dark:from-yellow-900/20 dark:to-slate-700 rounded-lg border border-yellow-200 dark:border-yellow-800">
                      <div className="flex items-center justify-between mb-1">
                        <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Gold : Silver</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">🥇:🥈</div>
                      </div>
                      <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {displayRatiosData.goldSilverRatio.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                        ${displayRatiosData.goldPrice.toFixed(2)} / ${displayRatiosData.silverPrice.toFixed(2)}
                      </div>
                    </div>

                    {/* Dow:Gold Ratio */}
                    <div className="p-3 bg-gradient-to-r from-blue-50 to-slate-50 dark:from-blue-900/20 dark:to-slate-700 rounded-lg border border-blue-200 dark:border-blue-800">
                      <div className="flex items-center justify-between mb-1">
                        <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Dow : Gold</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">📈:🥇</div>
                      </div>
                      <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {displayRatiosData.dowGoldRatio.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                        {displayRatiosData.dowPrice.toFixed(2)} / ${displayRatiosData.goldPrice.toFixed(2)}
                      </div>
                    </div>

                    {/* Last Updated */}
                    <div className="text-[10px] text-center text-slate-400 dark:text-slate-500">
                      Updated: {new Date(displayRatiosData.lastUpdated).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-8 text-slate-500 dark:text-slate-400">
                    <div className="text-3xl mb-2">⚖️</div>
                    <div className="text-sm">No ratios data</div>
                    <div className="text-xs mt-1">Click refresh to fetch</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Dashboard Tab */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Generate Report Buttons */}
            <div className="flex justify-end gap-3">
              <button
                onClick={generatePreciousMetalsReport}
                disabled={generatingPMReport}
                className="flex items-center gap-2 px-6 py-3 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium shadow-sm"
              >
                {generatingPMReport ? (
                  <>⏳ Fetching Market Data...</>
                ) : (
                  <>🪙 Precious Metals Market Report</>
                )}
              </button>
              <button
                onClick={generateReport}
                disabled={generatingReport}
                className="flex items-center gap-2 px-6 py-3 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium shadow-sm"
              >
                {generatingReport ? (
                  <>⏳ Generating Report...</>
                ) : (
                  <>📊 Generate AI Report</>
                )}
              </button>
            </div>

            {/* Report Display */}
            {reportContent && (
              <div className="bg-gradient-to-br from-blue-50 to-purple-50 dark:from-slate-800 dark:to-slate-900 rounded-xl shadow-lg border border-blue-200 dark:border-slate-700 overflow-hidden">
                {/* Header */}
                <div className="bg-gradient-to-r from-blue-600 to-purple-600 p-6 text-white">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-4xl">📊</span>
                      <div>
                        <h3 className="text-2xl font-bold">AI Investment Report</h3>
                        <p className="text-blue-100 text-sm">Generated {new Date().toLocaleDateString()} at {new Date().toLocaleTimeString()}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setReportContent('')}
                      className="text-white hover:bg-white/20 rounded-lg p-2 transition-colors"
                      title="Close report"
                    >
                      <span className="text-2xl">×</span>
                    </button>
                  </div>
                </div>
                
                {/* Content */}
                <div className="p-6 max-h-[70vh] overflow-y-auto">
                  <div className="space-y-6">
                    {(() => {
                      // Parse the report into sections
                      const sections = reportContent.split(/(?=\d+\.\s+[A-Z])/g);
                      
                      return sections.map((section, idx) => {
                        if (!section.trim()) return null;
                        
                        // Extract section title
                        const titleMatch = section.match(/^(\d+\.\s+)([^\n]+)/);
                        const title = titleMatch ? titleMatch[2] : '';
                        const content = titleMatch ? section.replace(titleMatch[0], '').trim() : section.trim();
                        
                        // Skip sections with preamble titles (starting with * or generic intro)
                        if (title.startsWith('*') || title.toLowerCase().includes('comprehensive investment analysis')) return null;
                        
                        // Skip sections with only single character content or title
                        if (title.length === 1 || content.length === 1) return null;
                        
                        // Skip empty content sections
                        if (!content || content.length < 5) return null;
                        
                        // Choose icon based on section title
                        let icon = '📋';
                        if (title.toLowerCase().includes('portfolio')) icon = '💼';
                        if (title.toLowerCase().includes('asset')) icon = '📈';
                        if (title.toLowerCase().includes('risk')) icon = '⚠️';
                        if (title.toLowerCase().includes('recommendation')) icon = '💡';
                        if (title.toLowerCase().includes('market')) icon = '🌍';
                        if (title.toLowerCase().includes('analysis')) icon = '🔍';
                        
                        return (
                          <div key={idx} className="bg-slate-50 dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                            {title && (
                              <div className="bg-gradient-to-r from-slate-50 to-slate-100 dark:from-slate-700 dark:to-slate-800 px-4 py-3 border-b border-slate-200 dark:border-slate-600">
                                <div className="flex items-center gap-2">
                                  <span className="text-2xl">{icon}</span>
                                  <h4 className="text-lg font-bold text-slate-900 dark:text-slate-100">{title}</h4>
                                </div>
                              </div>
                            )}
                            <div className="p-4">
                              <div className="prose prose-sm dark:prose-invert max-w-none">
                                {content.split('\n').map((line, lineIdx) => {
                                  const trimmed = line.trim();
                                  
                                  // Skip empty lines
                                  if (!trimmed) return <div key={lineIdx} className="h-2"></div>;
                                  
                                  // Skip markdown section separators and headers
                                  if (trimmed.match(/^#{1,6}\s*$/)) return null; // Just hashes: ###
                                  if (trimmed.match(/^#{1,6}\s+.+$/)) return null; // Hashes with text: ### Section
                                  if (trimmed.match(/^[-*_]{3,}$/)) return null; // Horizontal rules: ---, ***, ___
                                  
                                  // Bullet points
                                  if (trimmed.startsWith('•') || trimmed.startsWith('-')) {
                                    return (
                                      <div key={lineIdx} className="flex gap-2 mb-2">
                                        <span className="text-blue-600 dark:text-blue-400 font-bold">•</span>
                                        <span className="text-slate-700 dark:text-slate-300 leading-relaxed">
                                          {trimmed.substring(1).trim()}
                                        </span>
                                      </div>
                                    );
                                  }
                                  
                                  // Sub-headings (lines that end with :)
                                  if (trimmed.endsWith(':')) {
                                    return (
                                      <h5 key={lineIdx} className="font-semibold text-slate-900 dark:text-slate-100 mt-3 mb-2">
                                        {trimmed}
                                      </h5>
                                    );
                                  }
                                  
                                  // Bold text (**text**)
                                  const boldFormatted = trimmed.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-slate-900 dark:text-slate-100">$1</strong>');
                                  
                                  // Regular paragraphs
                                  return (
                                    <p key={lineIdx} className="text-slate-700 dark:text-slate-300 leading-relaxed mb-2" dangerouslySetInnerHTML={{__html: boldFormatted}}></p>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
                
                {/* Footer */}
                <div className="bg-slate-50 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium">💡 Powered by Groq AI</span>
                    <span className="mx-2">•</span>
                    <span>Llama 3.3 70B Model</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        const blob = new Blob([reportContent], { type: 'text/plain' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `investment-report-${new Date().toISOString().split('T')[0]}.txt`;
                        a.click();
                      }}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors text-sm font-medium flex items-center gap-2"
                    >
                      💾 Download
                    </button>
                    <button
                      onClick={() => setReportContent('')}
                      className="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-lg transition-colors text-sm font-medium"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Precious Metals Market Report Display */}
            {pmReportContent && (
              <div className="bg-white/80 dark:bg-slate-800 rounded-lg shadow-md border border-slate-200 dark:border-slate-700 overflow-hidden backdrop-blur-sm">
                {/* Header */}
                <div className="bg-gradient-to-r from-amber-600 to-amber-700 dark:from-amber-800 dark:to-amber-900 px-4 py-3 border-b border-amber-700 dark:border-amber-900">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-2xl">🪙</span>
                      <div>
                        <h3 className="text-lg font-bold text-white">Precious Metals Market Report</h3>
                        <p className="text-amber-100 text-xs">
                          {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setPMReportContent('')}
                      className="text-white/80 hover:text-white hover:bg-white/10 rounded p-1.5 transition-colors"
                      title="Close report"
                    >
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                </div>
                
                {/* Content */}
                <div className="p-4 max-h-[75vh] overflow-y-auto bg-slate-50 dark:bg-slate-900">
                  <div className="space-y-3">
                    {(() => {
                      // Parse the structured report data
                      const lines = pmReportContent.split('\n');
                      
                      // Extract prices from the report
                      const goldPriceLine = lines.find(l => l.includes('Gold (GC=F)'));
                      const silverPriceLine = lines.find(l => l.includes('Silver (SI=F)'));
                      const dowPriceLine = lines.find(l => l.includes('Dow Jones (^DJI)'));
                      
                      const goldPrice = goldPriceLine ? goldPriceLine.match(/\$?([\d,]+\.\d+)/)?.[1] : 'N/A';
                      const silverPrice = silverPriceLine ? silverPriceLine.match(/\$?([\d,]+\.\d+)/)?.[1] : 'N/A';
                      const dowPrice = dowPriceLine ? dowPriceLine.match(/([\d,]+\.\d+)/)?.[1] : 'N/A';
                      
                      // Extract ratios
                      const gsRatioLine = lines.find(l => l.startsWith('**') && l.includes('ounces of silver'));
                      const dgRatioLine = lines.find(l => l.startsWith('**') && l.includes('ounces of gold to buy'));
                      
                      const gsRatio = gsRatioLine ? gsRatioLine.match(/\*\*([\d.]+)\*\*/)?.[1] : 'N/A';
                      const dgRatio = dgRatioLine ? dgRatioLine.match(/\*\*([\d.]+)\*\*/)?.[1] : 'N/A';
                      
                      // Extract ratio statuses
                      const gsStatusLine = lines.find(l => l.includes('Current Status') && l.includes('Silver'));
                      const dgStatusLine = lines.find(l => l.includes('Current Status') && l.includes('Stocks'));
                      
                      const gsStatus = gsStatusLine ? gsStatusLine.split(':')[1]?.trim() : '';
                      const dgStatus = dgStatusLine ? dgStatusLine.split(':')[1]?.trim() : '';
                      
                      // Extract bubble proximity data
                      const bubbleProximityLine = lines.find(l => l.includes('**Bubble Proximity Score:**'));
                      const bubbleRiskLine = lines.find(l => l.match(/^\*\*[🟢🟡🟠🔴]/));
                      
                      const bubbleProximity = bubbleProximityLine ? bubbleProximityLine.match(/([\d.]+)%/)?.[1] : null;
                      const bubbleRiskText = bubbleRiskLine ? bubbleRiskLine.replace(/\*\*/g, '').trim() : 'N/A';
                      const bubbleRiskIcon = bubbleRiskText.charAt(0); // Get emoji
                      const bubbleRiskLevel = bubbleRiskText.substring(2); // Get text after emoji and space
                      
                      // Extract news section
                      const newsStartIdx = lines.findIndex(l => l.includes('## 📰 LATEST NEWS'));
                      const insightsStartIdx = lines.findIndex(l => l.includes('## 💡 QUICK INSIGHTS'));
                      
                      const newsLines = newsStartIdx > -1 && insightsStartIdx > -1 
                        ? lines.slice(newsStartIdx + 1, insightsStartIdx) 
                        : [];
                      
                      // Parse news articles
                      const newsArticles = [];
                      let currentArticle = null;
                      
                      newsLines.forEach(line => {
                        if (line.match(/^### \d+\./)) {
                          if (currentArticle) newsArticles.push(currentArticle);
                          currentArticle = { headline: line.replace(/^### \d+\.\s*/, '') };
                        } else if (line.startsWith('**Source:**') && currentArticle) {
                          const parts = line.split('|');
                          currentArticle.source = parts[0].replace('**Source:**', '').trim();
                          currentArticle.time = parts[1]?.replace('**Time:**', '').trim() || '';
                        } else if (line.startsWith('[Read more')) {
                          const urlMatch = line.match(/\(([^)]+)\)/);
                          if (currentArticle && urlMatch) currentArticle.url = urlMatch[1];
                        } else if (line && !line.startsWith('---') && !line.startsWith('*No significant') && currentArticle && !currentArticle.summary) {
                          currentArticle.summary = line;
                        }
                      });
                      if (currentArticle) newsArticles.push(currentArticle);
                      
                      return (
                        <>
                          {/* Market Data Cards */}
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                            {/* Gold */}
                            <div className="bg-gradient-to-br from-yellow-100 to-amber-100 dark:from-yellow-900/30 dark:to-amber-900/30 rounded-lg p-3 border border-yellow-300 dark:border-yellow-800">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-lg">🥇</span>
                                  <span className="text-xs font-semibold text-yellow-800 dark:text-yellow-200">Gold</span>
                                </div>
                                <div className="text-right">
                                  <div className="text-xl font-bold text-yellow-900 dark:text-yellow-100">
                                    ${goldPrice}
                                  </div>
                                  <div className="text-[10px] text-yellow-700 dark:text-yellow-300">per oz</div>
                                </div>
                              </div>
                            </div>
                            
                            {/* Silver */}
                            <div className="bg-gradient-to-br from-slate-200 to-gray-200 dark:from-slate-700 dark:to-gray-800 rounded-lg p-3 border border-slate-400 dark:border-slate-600">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-lg">🥈</span>
                                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Silver</span>
                                </div>
                                <div className="text-right">
                                  <div className="text-xl font-bold text-slate-900 dark:text-slate-100">
                                    ${silverPrice}
                                  </div>
                                  <div className="text-[10px] text-slate-600 dark:text-slate-300">per oz</div>
                                </div>
                              </div>
                            </div>
                            
                            {/* Dow Jones */}
                            <div className="bg-gradient-to-br from-blue-100 to-indigo-100 dark:from-blue-900/30 dark:to-indigo-900/30 rounded-lg p-3 border border-blue-300 dark:border-blue-800">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-lg">📈</span>
                                  <span className="text-xs font-semibold text-blue-800 dark:text-blue-200">Dow</span>
                                </div>
                                <div className="text-right">
                                  <div className="text-xl font-bold text-blue-900 dark:text-blue-100">
                                    {dowPrice}
                                  </div>
                                  <div className="text-[10px] text-blue-700 dark:text-blue-300">index</div>
                                </div>
                              </div>
                            </div>
                          </div>
                          
                          {/* Bubble Proximity Meter */}
                          {bubbleProximity && (
                            <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden">
                              <div className="bg-gradient-to-r from-orange-100 to-red-100 dark:from-orange-900/40 dark:to-red-900/40 px-3 py-2 border-b border-orange-200 dark:border-orange-800">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2">
                                    <span className="text-lg">⚠️</span>
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Bubble Proximity</h3>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-lg">{bubbleRiskIcon}</span>
                                    <span className="text-2xl font-black text-red-600 dark:text-red-400">{bubbleProximity}%</span>
                                  </div>
                                </div>
                              </div>
                              <div className="p-3">
                                {/* Progress Bar */}
                                <div className="mb-2">
                                  <div className="h-3 bg-gradient-to-r from-green-200 via-yellow-200 to-red-200 dark:from-green-900 dark:via-yellow-900 dark:to-red-900 rounded-full overflow-hidden">
                                    <div 
                                      className="h-full bg-gradient-to-r from-green-500 via-yellow-500 to-red-500 transition-all duration-500"
                                      style={{ width: `${bubbleProximity}%` }}
                                    ></div>
                                  </div>
                                  <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                                    <span>Safe</span>
                                    <span>Elevated</span>
                                    <span>Extreme</span>
                                  </div>
                                </div>
                                
                                {/* Indicators Grid */}
                                <div className="grid grid-cols-2 gap-2 text-xs mb-2">
                                  <div className="bg-slate-100 dark:bg-slate-700 rounded p-2">
                                    <div className="text-[10px] text-slate-600 dark:text-slate-400 mb-0.5">Gold:Silver</div>
                                    <div className="font-bold text-slate-900 dark:text-slate-100">{gsRatio} <span className="text-[10px] font-normal text-slate-500">(Bubble: ~30)</span></div>
                                  </div>
                                  <div className="bg-slate-100 dark:bg-slate-700 rounded p-2">
                                    <div className="text-[10px] text-slate-600 dark:text-slate-400 mb-0.5">Dow:Gold</div>
                                    <div className="font-bold text-slate-900 dark:text-slate-100">{dgRatio} <span className="text-[10px] font-normal text-slate-500">(Bubble: ~2)</span></div>
                                  </div>
                                </div>
                                
                                {/* Status Message */}
                                <div className="p-2 bg-slate-100 dark:bg-slate-700 rounded text-[11px] text-slate-700 dark:text-slate-300">
                                  <strong className="text-slate-900 dark:text-slate-100">{bubbleRiskLevel}:</strong> {
                                    parseFloat(bubbleProximity) < 40 
                                      ? 'Market conditions are normal.' 
                                      : parseFloat(bubbleProximity) < 60 
                                      ? 'Some bubble conditions emerging.' 
                                      : parseFloat(bubbleProximity) < 80 
                                      ? 'Elevated risk. Monitor closely.' 
                                      : 'Extreme conditions. High correction risk.'
                                  }
                                </div>
                              </div>
                            </div>
                          )}
                          
                          {/* Ratios */}
                          <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden">
                            <div className="bg-gradient-to-r from-purple-100 to-indigo-100 dark:from-purple-900/30 dark:to-indigo-900/30 px-3 py-2 border-b border-purple-200 dark:border-purple-800">
                              <div className="flex items-center gap-1.5">
                                <span className="text-base">🔢</span>
                                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Market Ratios</h3>
                              </div>
                            </div>
                            <div className="p-3 space-y-2">
                              {/* Gold:Silver Ratio */}
                              <div className="bg-slate-50 dark:bg-slate-700 rounded-lg p-2.5">
                                <div className="flex items-center justify-between mb-1.5">
                                  <div>
                                    <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100">Gold:Silver</h4>
                                    <p className="text-[10px] text-slate-600 dark:text-slate-400">oz silver per oz gold</p>
                                  </div>
                                  <div className="text-xl font-bold text-purple-600 dark:text-purple-400">{gsRatio}</div>
                                </div>
                                <div className="pt-1.5 border-t border-slate-200 dark:border-slate-600">
                                  <div className="text-[11px] text-slate-700 dark:text-slate-300 mb-1">{gsStatus}</div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                    Avg: 65-75 • {parseFloat(gsRatio) > 80 ? 'Silver undervalued' : parseFloat(gsRatio) < 60 ? 'Gold undervalued' : 'Balanced'}
                                  </div>
                                </div>
                              </div>
                              
                              {/* Dow:Gold Ratio */}
                              <div className="bg-slate-50 dark:bg-slate-700 rounded-lg p-2.5">
                                <div className="flex items-center justify-between mb-1.5">
                                  <div>
                                    <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100">Dow:Gold</h4>
                                    <p className="text-[10px] text-slate-600 dark:text-slate-400">oz gold to buy Dow</p>
                                  </div>
                                  <div className="text-xl font-bold text-indigo-600 dark:text-indigo-400">{dgRatio}</div>
                                </div>
                                <div className="pt-1.5 border-t border-slate-200 dark:border-slate-600">
                                  <div className="text-[11px] text-slate-700 dark:text-slate-300 mb-1">{dgStatus}</div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                    Peaks: 40-45 (stocks expensive) • Troughs: 1-6 (gold expensive)
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                          
                          {/* News Section */}
                          {newsArticles.length > 0 && (
                            <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden">
                              <div className="bg-gradient-to-r from-amber-100 to-orange-100 dark:from-amber-900/30 dark:to-orange-900/30 px-3 py-2 border-b border-amber-200 dark:border-amber-800">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-base">📰</span>
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Latest News</h3>
                                  </div>
                                  <span className="text-[10px] bg-amber-200 dark:bg-amber-800 text-amber-800 dark:text-amber-200 px-1.5 py-0.5 rounded-full">
                                    {newsArticles.length}
                                  </span>
                                </div>
                              </div>
                              <div className="p-2 space-y-2 max-h-[300px] overflow-y-auto">
                                {newsArticles.map((article, idx) => (
                                  <div key={idx} className="bg-slate-50 dark:bg-slate-700 rounded p-2.5 border border-slate-200 dark:border-slate-600">
                                    <h4 className="font-semibold text-xs text-slate-900 dark:text-slate-100 mb-1 leading-tight">
                                      {article.headline}
                                    </h4>
                                    <div className="flex items-center gap-1.5 text-[10px] text-slate-600 dark:text-slate-400 mb-1.5">
                                      <span className="font-medium">{article.source}</span>
                                      <span>•</span>
                                      <span>{article.time}</span>
                                    </div>
                                    {article.summary && (
                                      <p className="text-[11px] text-slate-700 dark:text-slate-300 mb-1.5 line-clamp-2">
                                        {article.summary}
                                      </p>
                                    )}
                                    {article.url && (
                                      <a 
                                        href={article.url} 
                                        target="_blank" 
                                        rel="noopener noreferrer"
                                        className="text-[10px] text-amber-600 dark:text-amber-400 hover:underline font-medium"
                                      >
                                        Read more →
                                      </a>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          
                          {newsArticles.length === 0 && (
                            <div className="bg-slate-50 dark:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-600 p-4 text-center">
                              <span className="text-2xl mb-1 block">📰</span>
                              <p className="text-xs text-slate-600 dark:text-slate-400">No significant news in last 24h</p>
                            </div>
                          )}
                          
                          {/* Disclaimer */}
                          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-2.5">
                            <div className="flex items-start gap-2">
                              <span className="text-sm">ℹ️</span>
                              <div className="text-[10px] text-blue-800 dark:text-blue-200 leading-relaxed">
                                <p className="font-semibold mb-0.5">Disclaimer</p>
                                <p>For informational purposes only. Not investment advice. Data: Yahoo Finance, Finnhub. Consult a financial advisor.</p>
                              </div>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
                
                {/* Footer */}
                <div className="bg-slate-100 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 px-3 py-2.5 flex items-center justify-between">
                  <div className="text-[10px] text-slate-600 dark:text-slate-400">
                    <span className="font-medium">Real-Time Market Data</span>
                    <span className="mx-1.5">•</span>
                    <span>Yahoo Finance & Finnhub</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        const blob = new Blob([pmReportContent], { type: 'text/plain' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `precious-metals-report-${new Date().toISOString().split('T')[0]}.txt`;
                        a.click();
                      }}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-medium flex items-center gap-1"
                    >
                      💾 Save
                    </button>
                    <button
                      onClick={() => setPMReportContent('')}
                      className="px-3 py-1.5 bg-slate-300 dark:bg-slate-700 hover:bg-slate-400 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded text-xs font-medium"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <div className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-2">Total Value</div>
                <div className="text-3xl font-bold text-slate-900 dark:text-slate-50">
                  {metrics.totalValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                </div>
                <div className={`text-sm font-semibold mt-2 ${metrics.change24hPercent >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                  {metrics.change24hPercent >= 0 ? '▲' : '▼'} {Math.abs(metrics.change24hPercent).toFixed(2)}% (24h)
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{ratesLine}</div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <div className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-2">Total Cost</div>
                <div className="text-3xl font-bold text-slate-900 dark:text-slate-50">
                  {metrics.totalCost.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <div className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-2 flex items-center gap-2">
                  Total Gain/Loss
                  {metrics.totalGainLoss >= 0 ? '📈' : '📉'}
                </div>
                <div className={`text-3xl font-bold ${metrics.totalGainLoss >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {Math.abs(metrics.totalGainLoss).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <div className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-2">Return %</div>
                <div className={`text-3xl font-bold ${metrics.totalGainLossPercent >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {metrics.totalGainLossPercent.toFixed(2)}%
                </div>
              </div>
            </div>

            {/* Asset Allocation */}
            {/* Asset Allocation */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Asset Allocation</h3>
              
              {assetAllocation.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Pie Chart */}
                  <div className="flex flex-col items-center justify-center">
                    <div style={{ maxWidth: '300px', maxHeight: '300px' }}>
                      <canvas ref={pieChartRef}></canvas>
                    </div>
                    {renderPieLegend(assetAllocation.map(a => ({ name: a.name, color: COLORS[a.name] || '#64748b' })), setSelectedAssetType)}
                  </div>

                  {/* Legend with values */}
                  <div className="space-y-3">
                    {assetAllocation.map((asset) => {
                      const percentage = (asset.value / metrics.totalValue) * 100;
                      const plnValue = asset.value; // Already in PLN
                      return (
                        <div 
                          key={asset.name}
                          onClick={() => setSelectedAssetType(asset.name)}
                          className="flex items-center justify-between p-3 bg-slate-100 dark:bg-slate-700 rounded-lg cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors group"
                          title={`Click to see all ${asset.name} positions`}
                        >
                          <div className="flex items-center gap-3">
                            <div 
                              className="w-4 h-4 rounded-full group-hover:scale-110 transition-transform" 
                              style={{ backgroundColor: COLORS[asset.name] || '#64748b' }}
                            ></div>
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-slate-100">
                              {asset.name} →
                            </span>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                              {plnValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">{percentage.toFixed(1)}%</div>
                          </div>
                        </div>
                      );
                    })}
                    <p className="text-xs text-center text-slate-500 dark:text-slate-400 pt-2">
                      💡 Click on any asset type to see detailed positions
                    </p>
                  </div>
                </div>
              ) : (
                <div className="text-center text-slate-500 dark:text-slate-400 py-8">
                  No positions to display
                </div>
              )}
            </div>


            {/* Precious Metals Sub-Type Allocation */}
            {preciousMetalsAllocation.length > 0 && (
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Precious Metals Allocation</h3>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Pie Chart */}
                  <div className="flex flex-col items-center justify-center">
                    <div style={{ maxWidth: '300px', maxHeight: '300px' }}>
                      <canvas ref={pmPieChartRef}></canvas>
                    </div>
                    {renderPieLegend(preciousMetalsAllocation.map(a => ({ name: a.name, color: PRECIOUS_METALS_COLORS[a.name] || '#f59e0b' })), setSelectedMetalType)}
                  </div>

                  {/* Legend with values */}
                  <div className="space-y-3">
                    {preciousMetalsAllocation.map((metal) => {
                      const totalPM = preciousMetalsAllocation.reduce((sum, m) => sum + m.value, 0);
                      const percentage = (metal.value / totalPM) * 100;
                      const plnValue = metal.value; // Already in PLN
                      return (
                        <div 
                          key={metal.name} 
                          onClick={() => setSelectedMetalType(metal.name)}
                          className="flex items-center justify-between p-3 bg-slate-100 dark:bg-slate-700 rounded-lg cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors group"
                          title={`Click to see all ${metal.name} positions`}
                        >
                          <div className="flex items-center gap-3">
                            <div 
                              className="w-4 h-4 rounded-full group-hover:scale-110 transition-transform" 
                              style={{ backgroundColor: PRECIOUS_METALS_COLORS[metal.name] || '#f59e0b' }}
                            ></div>
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-slate-100">
                              {metal.name} →
                            </span>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                              {plnValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">{percentage.toFixed(1)}%</div>
                          </div>
                        </div>
                      );
                    })}
                    <p className="text-xs text-center text-slate-500 dark:text-slate-400 pt-2">
                      💡 Click on any metal to see detailed positions
                    </p>
                  </div>
                </div>
              </div>
            )}


            {/* IKE/IKZE Asset Allocation */}
            {ikeIkzeAllocation.length > 0 && (
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">IKE/IKZE Asset Allocation</h3>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Pie Chart */}
                  <div className="flex flex-col items-center justify-center">
                    <div style={{ maxWidth: '300px', maxHeight: '300px' }}>
                      <canvas ref={ikePieChartRef}></canvas>
                    </div>
                    {renderPieLegend(ikeIkzeAllocation.map(a => ({ name: a.name, color: COLORS[a.name] || '#64748b' })), setSelectedIkeIkzeAssetType)}
                  </div>

                  {/* Legend with values */}
                  <div className="space-y-3">
                    {ikeIkzeAllocation.map((asset) => {
                      const totalIkeIkze = ikeIkzeAllocation.reduce((sum, a) => sum + a.value, 0);
                      const percentage = (asset.value / totalIkeIkze) * 100;
                      const plnValue = asset.value; // Already in PLN
                      return (
                        <div 
                          key={asset.name} 
                          onClick={() => setSelectedIkeIkzeAssetType(asset.name)}
                          className="flex items-center justify-between p-3 bg-slate-100 dark:bg-slate-700 rounded-lg cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors group"
                          title={`Click to see all ${asset.name} positions with IKE/IKZE tag`}
                        >
                          <div className="flex items-center gap-3">
                            <div 
                              className="w-4 h-4 rounded-full group-hover:scale-110 transition-transform" 
                              style={{ backgroundColor: COLORS[asset.name] || '#64748b' }}
                            ></div>
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-slate-100">
                              {asset.name} →
                            </span>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                              {plnValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">{percentage.toFixed(1)}%</div>
                          </div>
                        </div>
                      );
                    })}
                    <div className="pt-3 mt-3 border-t border-slate-300 dark:border-slate-600">
                      <div className="flex items-center justify-between px-3">
                        <span className="text-sm font-bold text-slate-700 dark:text-slate-300">Total IKE/IKZE Value</span>
                        <span className="text-sm font-bold text-blue-600 dark:text-blue-400">
                          {ikeIkzeAllocation.reduce((sum, a) => sum + a.value, 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-center text-slate-500 dark:text-slate-400 pt-2">
                      💡 Click on any asset type to see IKE/IKZE positions
                    </p>
                  </div>
                </div>
              </div>
            )}


            {/* Tax View (Belka estimate) */}
            {displayPositions.length > 0 && (() => {
              const order = ['taxable', 'crypto', 'ike', 'ikze', 'oki', 'physical', 'cash'];
              const shown = order.filter(k => taxView.groups[k].positions.length > 0);
              const gainClass = (n) => n > 0 ? 'text-green-600 dark:text-green-400' : n < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400';
              const signedPLN = (n) => `${n > 0 ? '+' : ''}${formatPLN(n)}`;
              const cols = 'grid grid-cols-3 sm:grid-cols-[minmax(0,1fr)_8.5rem_8.5rem_7.5rem] gap-x-2 sm:gap-x-3 gap-y-0.5 items-center';

              return (
                <div id="tax-view" className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                  {/* Header (toggles the panel) */}
                  <button
                    onClick={() => setTaxViewOpen(!taxViewOpen)}
                    aria-expanded={taxViewOpen}
                    className="w-full px-4 md:px-6 py-4 flex items-center justify-between gap-3 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors text-left"
                  >
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">🧾 Tax View · if sold today</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {taxViewOpen
                          ? 'Estimated Belka tax (19%) if you sold everything today. An estimate, not tax advice.'
                          : <>Estimated tax <span className={`font-semibold tabular-nums ${taxView.totalTax > 0 ? 'text-red-600 dark:text-red-400' : ''}`}>{taxView.totalTax > 0 ? '−' : ''}{formatPLN(taxView.totalTax)}</span> · you'd keep <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatPLN(taxView.netValue)}</span></>}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-sm text-slate-600 dark:text-slate-400">{taxViewOpen ? 'Hide' : 'Show'}</span>
                      <svg
                        className={`w-5 h-5 text-slate-600 dark:text-slate-400 transition-transform ${taxViewOpen ? 'rotate-180' : ''}`}
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </button>

                  {taxViewOpen && (
                  <div className="px-4 md:px-6 pb-4 md:pb-6">

                  {/* Summary tiles */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
                    <div className="bg-white dark:bg-slate-700/60 rounded-lg p-3 border border-slate-200 dark:border-slate-600">
                      <div className="text-xs text-slate-500 dark:text-slate-400">Portfolio value</div>
                      <div className="text-xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">{formatPLN(taxView.totalValue)}</div>
                    </div>
                    <div className="bg-white dark:bg-slate-700/60 rounded-lg p-3 border border-slate-200 dark:border-slate-600">
                      <div className="text-xs text-slate-500 dark:text-slate-400">Estimated tax</div>
                      <div className={`text-xl font-bold tabular-nums ${taxView.totalTax > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-50'}`}>
                        {taxView.totalTax > 0 ? '−' : ''}{formatPLN(taxView.totalTax)}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-700/60 rounded-lg p-3 border border-emerald-300 dark:border-emerald-700">
                      <div className="text-xs text-slate-500 dark:text-slate-400">You'd keep</div>
                      <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatPLN(taxView.netValue)}</div>
                    </div>
                  </div>

                  {/* Groups */}
                  <div className={`${cols} hidden sm:grid px-3 pb-1 text-[10px] uppercase tracking-wide text-slate-400 dark:text-slate-500`}>
                    <span>Group</span>
                    <span className="text-right">Value</span>
                    <span className="text-right">Gain / loss</span>
                    <span className="text-right">Tax</span>
                  </div>
                  <div className="space-y-1.5">
                    {shown.map(key => {
                      const g = taxView.groups[key];
                      const meta = TAX_BUCKETS[key];
                      const open = expandedTaxGroup === key;
                      const taxed = key === 'taxable' || key === 'crypto';
                      return (
                        <div key={key} className="bg-white dark:bg-slate-700/50 rounded-lg border border-slate-200 dark:border-slate-600 overflow-hidden">
                          <button
                            onClick={() => setExpandedTaxGroup(open ? null : key)}
                            className={`${cols} w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors`}
                          >
                            <span className="col-span-3 sm:col-span-1 flex items-center gap-2 min-w-0">
                              <span>{meta.icon}</span>
                              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{meta.label}</span>
                              <span className="text-[10px] text-slate-400">{g.positions.length}</span>
                              <span className="text-slate-400 text-xs ml-auto sm:ml-0">{open ? '▲' : '▼'}</span>
                            </span>
                            <span className="text-right text-[11px] sm:text-sm whitespace-nowrap tabular-nums text-slate-900 dark:text-slate-50">
                              <span className="sm:hidden block text-[10px] text-slate-400">Value</span>
                              {formatPLN(g.valuePLN)}
                            </span>
                            <span className={`text-right text-[11px] sm:text-sm whitespace-nowrap tabular-nums ${gainClass(g.gainPLN)}`}>
                              <span className="sm:hidden block text-[10px] text-slate-400">Gain / loss</span>
                              {key === 'cash' ? '–' : signedPLN(g.gainPLN)}
                            </span>
                            <span className={`text-right text-[11px] sm:text-sm whitespace-nowrap font-semibold tabular-nums ${g.tax > 0 ? 'text-red-600 dark:text-red-400' : taxed ? 'text-slate-500 dark:text-slate-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                              <span className="sm:hidden block text-[10px] font-normal text-slate-400">Tax</span>
                              {taxed ? (g.tax > 0 ? `−${formatPLN(g.tax)}` : formatPLN(0)) : 'none'}
                            </span>
                          </button>

                          {open && (
                            <div className="px-3 pb-3 pt-1 border-t border-slate-100 dark:border-slate-600">
                              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">{meta.note}</p>
                              <div className="space-y-0.5">
                                {[...g.positions].sort((a, b) => b.valuePLN - a.valuePLN).map(p => (
                                  <div key={p.pos.id} className={`${cols} px-2 py-1 rounded text-[11px] sm:text-xs hover:bg-slate-50 dark:hover:bg-slate-700`}>
                                    <span className="col-span-3 sm:col-span-1 min-w-0 truncate text-slate-700 dark:text-slate-300">
                                      <span className="font-medium">{p.pos.symbol && p.pos.symbol !== '-' ? p.pos.symbol : p.pos.name}</span>
                                      {p.pos.symbol && p.pos.symbol !== '-' && <span className="text-slate-400"> · {p.pos.name}</span>}
                                    </span>
                                    <span className="text-right whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">{formatPLN(p.valuePLN)}</span>
                                    <span className={`text-right whitespace-nowrap tabular-nums ${gainClass(p.gainPLN)}`}>{key === 'cash' ? '–' : signedPLN(p.gainPLN)}</span>
                                    <span className="text-right whitespace-nowrap tabular-nums text-slate-500 dark:text-slate-400">
                                      {taxed ? (p.taxIfSold > 0 ? `−${formatPLN(p.taxIfSold)}` : '–') : 'none'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                              {taxed && g.positions.length > 1 && (
                                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-2">
                                  Per-position tax assumes you sell only that position. The group total nets gains against losses.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Losses that could reduce the tax */}
                  {taxView.losses.length > 0 && (
                    <div className="mt-5">
                      <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">📉 Losses that could reduce the tax</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                        Selling a position at a loss in the same year as your gains lowers the Belka tax on those gains. Crypto losses only offset crypto gains.
                      </p>
                      <div className="space-y-1">
                        {taxView.losses.map(p => (
                          <div key={p.pos.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3 px-3 py-1.5 rounded bg-white dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 text-xs">
                            <span className="min-w-0 truncate text-slate-700 dark:text-slate-300">
                              <span className="font-medium">{p.pos.symbol && p.pos.symbol !== '-' ? p.pos.symbol : p.pos.name}</span>
                              <span className="text-slate-400"> · {p.bucket === 'crypto' ? 'crypto' : 'securities'}</span>
                            </span>
                            <span className="sm:flex-shrink-0 tabular-nums">
                              <span className="text-red-600 dark:text-red-400">{formatPLN(p.gainPLN)}</span>
                              <span className="text-slate-400"> → offsets up to </span>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">{formatPLN(p.taxOffset)}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Notes */}
                  <div className="mt-5 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {taxView.groups.ikze.positions.length > 0 && (
                      <p>🛡 IKZE: no tax when selling inside the account. Withdrawing today's value would cost about <strong>{formatPLN(taxView.ikzePayoutTax)}</strong> (10% of the payout).</p>
                    )}
                    {taxView.okiOverLimit && (
                      <p className="text-amber-700 dark:text-amber-400">⚠️ Your OKI positions are above 100 000 zł. The yearly tax on account value may apply to the part above the limit.</p>
                    )}
                    <p>💱 Foreign positions use today's exchange rates ({ratesLine}) for the purchase cost too. The official calculation uses NBP rates from the day before each purchase and sale, so the real figure can differ.</p>
                    <p>📝 Doesn't include gains or losses you've already realised this year, losses carried over from earlier years, or broker fees. Your broker's annual statement (PIT-8C) is what goes on PIT-38.</p>
                  </div>
                  </div>
                  )}
                </div>
              );
            })()}

            {/* Detailed Positions - Collapsible Section */}
            {positions.length > 0 && (
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                {/* Header Button */}
                <button
                  onClick={() => setShowDetailedPositions(!showDetailedPositions)}
                  className="w-full px-6 py-4 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  <div className="text-left">
                    <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      📊 Detailed Positions
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Individual Positions Breakdown & All Positions by Value
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-slate-600 dark:text-slate-400">
                      {showDetailedPositions ? 'Hide' : 'Show'}
                    </span>
                    <svg 
                      className={`w-5 h-5 text-slate-600 dark:text-slate-400 transition-transform ${showDetailedPositions ? 'rotate-180' : ''}`}
                      fill="none" 
                      stroke="currentColor" 
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>

                {/* Collapsible Content */}
                {showDetailedPositions && (
                  <div className="p-6 border-t border-slate-200 dark:border-slate-700 space-y-6">
                    {/* Individual Positions Allocation */}
                    <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                      <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Individual Positions</h3>
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Chart */}
                        <div className="lg:col-span-2 flex items-center justify-center">
                          <div style={{ maxWidth: '500px', width: '100%' }}>
                            <canvas ref={positionsPieChartRef}></canvas>
                          </div>
                        </div>
                        
                        {/* Numbered List */}
                        <div className="space-y-2">
                          {(() => {
                            // Calculate aggregated positions (same logic as chart)
                            const aggregatedBySymbol = {};
                            displayPositions.forEach(pos => {
                              const valueNative = pos.quantity * pos.currentPrice;
                              const isPLN = getCurrency(pos) === 'PLN';
                              const valuePLN = toPLN(valueNative, pos);
                              const key = pos.symbol || pos.name || 'Unknown';
                              if (aggregatedBySymbol[key]) {
                                aggregatedBySymbol[key].value += valuePLN;
                              } else {
                                aggregatedBySymbol[key] = {
                                  name: pos.name || pos.symbol || 'Unknown',
                                  value: valuePLN,
                                  color: null
                                };
                              }
                            });
                            
                            let positionsData = Object.values(aggregatedBySymbol);
                            const totalPortfolioValue = positionsData.reduce((sum, p) => sum + p.value, 0);
                            
                            const threshold = 0.025;
                            const significantPositions = [];
                            let othersValue = 0;
                            
                            positionsData.forEach(pos => {
                              const percentage = pos.value / totalPortfolioValue;
                              if (percentage >= threshold) {
                                significantPositions.push(pos);
                              } else {
                                othersValue += pos.value;
                              }
                            });
                            
                            if (othersValue > 0) {
                              significantPositions.push({ name: 'Others', value: othersValue });
                            }
                            
                            significantPositions.sort((a, b) => b.value - a.value);
                            
                            // Generate colors (same as chart)
                            significantPositions.forEach((pos, i) => {
                              if (pos.name === 'Others') {
                                pos.color = '#94a3b8';
                              } else {
                                const hue = (i * 360) / significantPositions.length;
                                pos.color = `hsl(${hue}, 70%, 60%)`;
                              }
                            });
                            
                            return significantPositions.map((pos, index) => {
                              const percentage = ((pos.value / totalPortfolioValue) * 100).toFixed(1);
                              return (
                                <div key={index} className="flex items-center gap-2 p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors">
                                  <div className="flex-shrink-0 w-6 h-6 rounded-full bg-white dark:bg-slate-600 flex items-center justify-center text-xs font-bold" style={{ border: `2px solid ${pos.color}` }}>
                                    {index + 1}
                                  </div>
                                  <div className="flex-grow min-w-0">
                                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                      {pos.name}
                                    </div>
                                    <div className="text-xs text-slate-600 dark:text-slate-400">
                                      {percentage}% • {pos.value.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} PLN
                                    </div>
                                  </div>
                                </div>
                              );
                            });
                          })()}
                        </div>
                      </div>
                    </div>

                    {/* Positions Bar Chart */}
                    <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                      <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">All Positions by Value</h3>
                      {(() => {
                        // Calculate dynamic height based on number of unique positions
                        const aggregatedBySymbol = {};
                        displayPositions.forEach(pos => {
                          const key = pos.symbol || pos.name || 'Unknown';
                          aggregatedBySymbol[key] = true;
                        });
                        const uniquePositionsCount = Object.keys(aggregatedBySymbol).length;
                        // Min 400px, 30px per position
                        const chartHeight = Math.max(400, uniquePositionsCount * 30);
                        
                        return (
                          <div style={{ height: `${chartHeight}px` }}>
                            <canvas ref={positionsBarChartRef}></canvas>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Market Board Tab - condensed price list of all positions + watchlist, grouped by category */}
        {activeTab === 'market' && (() => {
          const hasSymbol = (it) => it.symbol && it.symbol !== '-';

          const ownedSymbols = new Set(displayPositions.filter(hasSymbol).map(p => p.symbol));

          // Build rows: positions first, then watchlist items (one row per symbol per category).
          // Several positions with the same symbol are combined into one row (summed value and gain/loss).
          const groups = {};
          const addRow = (category, row) => {
            const cat = category || 'Other';
            if (!groups[cat]) groups[cat] = [];
            const dup = hasSymbol(row)
              ? groups[cat].find(r => r.symbol === row.symbol)
              : null;
            if (!dup) {
              groups[cat].push(row);
            } else if (!dup.watchOnly && row.isPosition) {
              dup.positionCount += 1;
              dup.valueNative += row.valueNative;
              dup.valuePLN += row.valuePLN;
              dup.costPLN += row.costPLN;
              dup.taxPLN += row.taxPLN;
              dup.taxBuckets = [...new Set([...dup.taxBuckets, ...row.taxBuckets])];
              dup.tags = [...new Set([...dup.tags, ...row.tags])];
            }
          };

          displayPositions.forEach(pos => {
            const info = displayPriceData[pos.symbol];
            const currency = getCurrency(pos);
            const fx = fxRate(currency) ?? 1;
            const qty = Number(pos.quantity) || 0;
            const price = Number(pos.currentPrice) || 0;
            const avg = Number(pos.avgPrice) || 0;
            const tax = getPositionTax(pos);
            addRow(pos.type, {
              key: `p-${pos.id}`,
              name: pos.name || pos.symbol,
              symbol: hasSymbol(pos) ? pos.symbol : '',
              price: pos.currentPrice,
              currency,
              watchOnly: false,
              isPosition: true,
              tags: pos.tags || [],
              positionCount: 1,
              valueNative: qty * price,
              valuePLN: qty * price * fx,
              costPLN: qty * avg * fx,
              taxPLN: tax.taxIfSold,
              taxBuckets: [tax.bucket],
              change24h: info && typeof info.change24h === 'number' ? info.change24h : null
            });
          });

          displayWatchlist.forEach(item => {
            const info = displayWatchlistPriceData[item.symbol];
            addRow(item.type, {
              key: `w-${item.id}`,
              name: item.name || item.symbol,
              symbol: hasSymbol(item) ? item.symbol : '',
              price: info && info.currentPrice != null ? info.currentPrice : item.currentPrice,
              currency: (info && info.currency) || getCurrency(item),
              watchOnly: !ownedSymbols.has(item.symbol),
              isPosition: false,
              tags: item.tags || [],
              change24h: info && typeof info.change24h === 'number' ? info.change24h : null
            });
          });

          // ---------- Hover tooltip ----------
          const esc = (v) => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
          const fmt2 = (n) => Number(n).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          const fmtPrice = (row) => row.priceText ? row.priceText : (row.price != null && !isNaN(row.price))
            ? withCurrency(fmt2(row.price), row.currency)
            : '–';
          const signColor = (n) => n > 0 ? '#4ade80' : n < 0 ? '#f87171' : '#94a3b8';
          const signed = (n, text) => `${n > 0 ? '+' : ''}${text}`;

          const tooltipHtml = (row) => {
            const line = (label, value, color) =>
              `<div style="display:flex;justify-content:space-between;gap:16px;"><span style="color:#94a3b8;">${label}</span><span style="font-variant-numeric:tabular-nums;font-weight:600;${color ? `color:${color};` : ''}">${value}</span></div>`;
            const tags = row.isOther ? '' : row.tags && row.tags.length
              ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin:6px 0 2px;">${row.tags.map(t => `<span style="padding:1px 7px;border-radius:9999px;background:rgba(59,130,246,.25);color:#bfdbfe;font-size:10px;font-weight:600;">${esc(t)}</span>`).join('')}</div>`
              : `<div style="color:#64748b;font-size:10px;margin:4px 0 2px;">No tags</div>`;
            const change = row.changeBp !== undefined
              ? (row.changeBp == null
                  ? line('24h change', '–')
                  : line('24h change', signed(row.changeBp, `${row.changeBp.toFixed(1)} bp`) + ` <span style="color:#94a3b8;font-weight:400;">(${signed(row.changeBp, (row.changeBp / 100).toFixed(3))} pp)</span>`, signColor(row.changeBp)))
              : row.change24h == null
                ? line('24h change', '–')
                : line('24h change', signed(row.change24h, `${row.change24h.toFixed(2)}%`), signColor(row.change24h));

            let holding;
            if (row.isPosition) {
              const gain = row.valuePLN - row.costPLN;
              const gainPct = row.costPLN > 0 ? (gain / row.costPLN) * 100 : null;
              const valueText = row.currency === 'PLN'
                ? `${fmt2(row.valuePLN)} PLN`
                : `${fmt2(row.valuePLN)} PLN <span style="color:#94a3b8;font-weight:400;">(${withCurrency(fmt2(row.valueNative), row.currency)})</span>`;
              holding =
                line('Value', valueText) +
                line('Total gain/loss',
                  `${signed(gain, `${fmt2(gain)} PLN`)}${gainPct === null ? '' : ` (${signed(gainPct, `${gainPct.toFixed(2)}%`)})`}`,
                  signColor(gain)) +
                (() => {
                  const taxedRow = row.taxBuckets.some(b => b === 'taxable' || b === 'crypto');
                  if (row.taxBuckets.every(b => b === 'cash')) return '';
                  if (!taxedRow) {
                    const labels = row.taxBuckets.map(b => b === 'physical' ? 'physical metal' : TAX_BUCKETS[b].label).join(', ');
                    return line('Tax if sold now', `none · ${esc(labels)}`, '#4ade80');
                  }
                  const mixed = row.taxBuckets.length > 1;
                  return line('Tax if sold now',
                    `${row.taxPLN > 0 ? '−' : ''}${fmt2(row.taxPLN)} PLN${mixed ? ' <span style="color:#94a3b8;font-weight:400;">(part sheltered)</span>' : ''}`,
                    row.taxPLN > 0 ? '#f87171' : '#94a3b8');
                })() +
                (row.positionCount > 1 ? `<div style="color:#64748b;font-size:10px;margin-top:4px;">Combined from ${row.positionCount} positions</div>` : '');
            } else {
              holding = row.isOther
                ? `<div style="color:#94a3b8;margin-top:2px;">📈 ${esc(row.note)}</div>` +
                  (row.updatedAt ? `<div style="color:#64748b;font-size:10px;margin-top:2px;">Updated ${new Date(row.updatedAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}</div>` : '')
                : `<div style="color:#94a3b8;font-style:italic;margin-top:2px;">👁 Watchlist only · not held</div>`;
            }

            return `
              <div style="font-weight:700;font-size:13px;color:#f8fafc;white-space:normal;">${esc(row.name)}</div>
              <div style="color:#94a3b8;font-size:11px;">${esc(row.symbol || 'No symbol')}</div>
              ${tags}
              <div style="border-top:1px solid rgba(148,163,184,.25);margin:6px 0;"></div>
              <div style="display:grid;gap:3px;">
                ${line(row.changeBp !== undefined ? 'Yield' : 'Price', fmtPrice(row))}
                ${change}
                ${holding}
              </div>`;
          };

          const showBoardTooltip = (row, el) => {
            const tip = boardTooltipRef.current;
            if (!tip || !el) return;
            tip.innerHTML = tooltipHtml(row);
            tip.style.left = '0px'; // measure at full width before positioning
            tip.style.top = '0px';
            tip.style.display = 'block';
            const r = el.getBoundingClientRect();
            const w = tip.offsetWidth, h = tip.offsetHeight, m = 8;
            const left = Math.min(Math.max(m, r.left + r.width / 2 - w / 2), window.innerWidth - w - m);
            const top = r.top - h - m >= m ? r.top - h - m : Math.min(r.bottom + m, window.innerHeight - h - m);
            tip.style.left = `${left}px`;
            tip.style.top = `${top}px`;
          };
          const hideBoardTooltip = () => {
            if (boardTooltipRef.current) boardTooltipRef.current.style.display = 'none';
          };

          // "Other" section: market instruments that aren't holdings (always shown, always last)
          groups['Other'] = [
            ...(groups['Other'] || []),
            ...OTHER_INSTRUMENTS.map(inst => {
              const q = otherQuotes[inst.symbol];
              return {
                key: `o-${inst.symbol}`,
                name: inst.name,
                symbol: inst.symbol,
                price: q ? q.price : null,
                priceText: q && q.price != null
                  ? Number(q.price).toLocaleString('pl-PL', { minimumFractionDigits: inst.decimals, maximumFractionDigits: inst.decimals }) + (inst.kind === 'yield' ? '%' : '')
                  : null,
                change24h: q && typeof q.change24h === 'number' ? q.change24h : null,
                changeBp: inst.kind === 'yield' ? (q && typeof q.changeBp === 'number' ? q.changeBp : null) : undefined,
                isOther: true,
                note: inst.note,
                updatedAt: q ? q.updatedAt : null,
                watchOnly: false,
                isPosition: false,
                tags: []
              };
            })
          ];

          // Order categories like the rest of the app; unknown ones go last
          const categories = Object.keys(groups).sort((a, b) => {
            const ia = assetTypes.indexOf(a), ib = assetTypes.indexOf(b);
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
          });

          const gridCols = 'minmax(0, 1fr) 3.25rem 5.25rem 3.5rem';

          // Refresh positions, then watchlist (one after the other to keep API bursts small)
          const refreshingBoard = loadingPrices || loadingWatchlistPrices || loadingOther;
          const refreshBoardPrices = async () => {
            if (refreshingBoard) return;
            if (displayPositions.length > 0) await fetchAllPrices();
            if (displayWatchlist.length > 0) await fetchWatchlistPrices();
            await fetchOtherQuotes();
          };

          return (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">Market Board</h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Positions + watchlist · 24h change · <span className="italic">👁 watchlist only</span>
                    {lastPriceUpdate && <> · updated {lastPriceUpdate.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</>}
                  </p>
                </div>
                <button
                  onClick={refreshBoardPrices}
                  disabled={refreshingBoard}
                  className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Refresh prices for positions and watchlist items"
                >
                  {refreshingBoard ? (
                    <>
                      <span className="animate-spin w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full"></span>
                      {loadingPrices ? 'Positions…' : loadingWatchlistPrices ? 'Watchlist…' : 'Other…'}
                    </>
                  ) : (
                    <>🔄 Refresh prices</>
                  )}
                </button>
              </div>

              {categories.length === 0 ? (
                <div className="text-center py-12 text-slate-500 dark:text-slate-400 text-sm">
                  No positions or watchlist items yet
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-start">
                  {categories.map(cat => {
                    const rows = cat === 'Other'
                      ? [...groups[cat]]
                      : [...groups[cat]].sort((a, b) => String(a.name).localeCompare(String(b.name)));
                    return (
                      <div key={cat} className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                        {/* Panel header */}
                        <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-700">
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: COLORS[cat] || '#64748b' }}
                            ></div>
                            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{cat}</h3>
                          </div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">{rows.length}</span>
                        </div>

                        {/* Column labels */}
                        <div
                          className="grid gap-x-1.5 px-3 py-1 text-[9px] uppercase tracking-wide text-slate-400 dark:text-slate-500"
                          style={{ gridTemplateColumns: gridCols }}
                        >
                          <span>Name</span>
                          <span>Symbol</span>
                          <span className="text-right">Price</span>
                          <span className="text-right">24h</span>
                        </div>

                        {/* Rows */}
                        <div className="px-1.5 pb-1.5 space-y-px">
                          {rows.map(row => (
                            <div
                              key={row.key}
                              data-board-row
                              onPointerEnter={(e) => { if (e.pointerType === 'mouse') showBoardTooltip(row, e.currentTarget); }}
                              onPointerLeave={(e) => { if (e.pointerType === 'mouse') hideBoardTooltip(); }}
                              onClick={(e) => showBoardTooltip(row, e.currentTarget)}
                              className={`grid items-center gap-x-1.5 px-1.5 py-0.5 rounded cursor-default hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors border-l-2 ${row.watchOnly ? 'border-dashed border-slate-300 dark:border-slate-500 bg-slate-100/60 dark:bg-slate-700/30' : 'border-transparent'}`}
                              style={{ gridTemplateColumns: gridCols }}
                            >
                              <span
                                className={`text-[11px] truncate ${row.watchOnly ? 'italic text-slate-500 dark:text-slate-400' : 'font-medium text-slate-800 dark:text-slate-200'}`}
                              >
                                {row.watchOnly && <span className="not-italic mr-1 text-[9px]">👁</span>}
                                {row.name}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {row.symbol || '–'}
                              </span>
                              <span className="text-[11px] text-slate-900 dark:text-slate-50 text-right whitespace-nowrap tabular-nums">
                                {row.priceText ? row.priceText : row.price != null && !isNaN(row.price)
                                  ? withCurrency(Number(row.price).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), row.currency)
                                  : '–'}
                              </span>
                              {(() => {
                                // Yields show the change in basis points; everything else in %
                                const isYield = row.changeBp !== undefined;
                                const v = isYield ? row.changeBp : row.change24h;
                                return (
                                  <span
                                    className={`text-[10px] font-semibold text-right whitespace-nowrap tabular-nums ${
                                      v == null || v === 0
                                        ? 'text-slate-400 dark:text-slate-500'
                                        : v > 0
                                          ? 'text-green-600 dark:text-green-400'
                                          : 'text-red-600 dark:text-red-400'
                                    }`}
                                    title={isYield ? 'Change in basis points (1 bp = 0.01 percentage point)' : undefined}
                                  >
                                    {v == null
                                      ? '–'
                                      : isYield
                                        ? `${v > 0 ? '+' : ''}${v.toFixed(1)} bp`
                                        : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`}
                                  </span>
                                );
                              })()}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Hover tooltip (filled and positioned by showBoardTooltip) */}
              <div
                ref={boardTooltipRef}
                role="tooltip"
                style={{
                  position: 'fixed',
                  display: 'none',
                  zIndex: 9999,
                  pointerEvents: 'none',
                  margin: 0, // the panel's space-y-4 would otherwise push it down by 16px
                  minWidth: '210px',
                  maxWidth: '280px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'rgba(15, 23, 42, 0.96)',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  boxShadow: '0 10px 25px rgba(0, 0, 0, 0.35)',
                  color: '#e2e8f0',
                  fontSize: '12px',
                  lineHeight: '1.45'
                }}
              ></div>
            </div>
          );
        })()}

        {/* Positions Tab */}
        {activeTab === 'positions' && (
          <div className="space-y-6">
            {renderCurrencyReview()}
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Holdings</h2>
                {lastPriceUpdate && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Last updated: {lastPriceUpdate.toLocaleTimeString()}
                  </p>
                )}
              </div>
              <div className="flex gap-3">
                <button
                  onClick={fetchAllPrices}
                  disabled={loadingPrices}
                  className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50"
                  title="Refresh prices from live market data"
                >
                  {loadingPrices ? (
                    <>
                      <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full"></div>
                      Updating...
                    </>
                  ) : (
                    <>
                      🔄 Refresh Prices
                    </>
                  )}
                </button>
                <button
                  onClick={() => setShowAddPosition(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                  ➕ Add Position
                </button>
              </div>
            </div>

            {showAddPosition && (
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <h3 className="text-lg font-semibold mb-4">Add New Position</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Asset Type *</label>
                    <select
                      value={newPosition.type}
                      onChange={(e) => setNewPosition({ ...newPosition, type: e.target.value })}
                      className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    >
                      {assetTypes.map(type => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                  </div>

                  {newPosition.type === 'Cash' || newPosition.type === 'Crypto' ? (
                    <>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Name *</label>
                        <input
                          type="text"
                          placeholder={newPosition.type === 'Cash' ? 'e.g., Savings Account, Emergency Fund' : 'e.g., Bitcoin, Ethereum'}
                          value={newPosition.name}
                          onChange={(e) => setNewPosition({ ...newPosition, name: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                      </div>

                      {newPosition.type === 'Crypto' && (
                        <div>
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Symbol <span className="font-normal text-slate-400">(optional)</span>
                          </label>
                          <input
                            type="text"
                            placeholder="e.g., BTC, ETH.CRYPTO or IBIT.US"
                            value={newPosition.symbol}
                            onChange={(e) => setNewPosition({ ...newPosition, symbol: e.target.value.toUpperCase() })}
                            className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                          />
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {isCryptoFund(newPosition)
                              ? 'Exchange-listed crypto fund: priced automatically, like a stock.'
                              : 'BTC or BTC.CRYPTO = the coin itself, tracked by total value. For a crypto ETF/ETP add its exchange (e.g. IBIT.US, BTCE.DE) to get live prices.'}
                          </p>
                        </div>
                      )}

                      {renderCurrencySelect('focus:ring-blue-500')}

                      {isCryptoFund(newPosition) ? (
                        <>
                          <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Quantity *</label>
                            <input
                              type="number"
                              placeholder="0"
                              value={newPosition.quantity}
                              onChange={(e) => setNewPosition({ ...newPosition, quantity: e.target.value })}
                              className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Average Price ({formCurrency}) *</label>
                            <input
                              type="number"
                              placeholder="0.00"
                              value={newPosition.avgPrice}
                              onChange={(e) => setNewPosition({ ...newPosition, avgPrice: e.target.value })}
                              className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Current Price ({formCurrency})</label>
                            <input
                              type="number"
                              placeholder="Optional · fetched automatically"
                              value={newPosition.currentPrice}
                              onChange={(e) => setNewPosition({ ...newPosition, currentPrice: e.target.value })}
                              className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                            />
                          </div>
                        </>
                      ) : (
                        <div>
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Total Value ({formCurrency}) *</label>
                          <input
                            type="number"
                            placeholder="0.00"
                            value={newPosition.totalValue}
                            onChange={(e) => setNewPosition({ ...newPosition, totalValue: e.target.value })}
                            className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Tags (optional)</label>
                        <div className="flex gap-3">
                          {availableTags.map(tag => (
                            <label key={tag} className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={newPosition.tags.includes(tag)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setNewPosition({ ...newPosition, tags: [...newPosition.tags, tag] });
                                  } else {
                                    setNewPosition({ ...newPosition, tags: newPosition.tags.filter(t => t !== tag) });
                                  }
                                }}
                                className="w-4 h-4 text-blue-600 border-slate-300 dark:border-slate-600 rounded focus:ring-blue-500"
                              />
                              <span className="text-sm text-slate-700 dark:text-slate-300">{tag}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      {newPosition.type === 'Precious Metals' && (
                        <div>
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Sub-Type</label>
                          <select
                            value={newPosition.subType}
                            onChange={(e) => setNewPosition({ ...newPosition, subType: e.target.value })}
                            className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                          >
                            <option value="">Select metal...</option>
                            {preciousMetalsSubTypes.map(subType => (
                              <option key={subType} value={subType}>{subType}</option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Symbol (optional)</label>
                        <input
                          type="text"
                          placeholder="e.g., AAPL.US, GDXJ.UK, BTC.CRYPTO"
                          value={newPosition.symbol}
                          onChange={(e) => setNewPosition({ ...newPosition, symbol: e.target.value.toUpperCase() })}
                          className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Format: SYMBOL.EXCHANGE (leave empty to skip price tracking)</p>
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Name *</label>
                        <input
                          type="text"
                          placeholder="e.g., Apple Inc."
                          value={newPosition.name}
                          onChange={(e) => setNewPosition({ ...newPosition, name: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Quantity *</label>
                        <input
                          type="number"
                          placeholder="0"
                          value={newPosition.quantity}
                          onChange={(e) => setNewPosition({ ...newPosition, quantity: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                      </div>
                      
                      {renderCurrencySelect('focus:ring-blue-500')}

                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Average Price ({formCurrency}) *
                        </label>
                        <input
                          type="number"
                          placeholder="0.00"
                          value={newPosition.avgPrice}
                          onChange={(e) => setNewPosition({ ...newPosition, avgPrice: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Current Price ({formCurrency})
                        </label>
                        <input
                          type="number"
                          placeholder="Optional"
                          value={newPosition.currentPrice}
                          onChange={(e) => setNewPosition({ ...newPosition, currentPrice: e.target.value })}
                          className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Tags (optional)</label>
                        <div className="flex gap-3">
                          {availableTags.map(tag => (
                            <label key={tag} className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={newPosition.tags.includes(tag)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setNewPosition({ ...newPosition, tags: [...newPosition.tags, tag] });
                                  } else {
                                    setNewPosition({ ...newPosition, tags: newPosition.tags.filter(t => t !== tag) });
                                  }
                                }}
                                className="w-4 h-4 text-blue-600 border-slate-300 dark:border-slate-600 rounded focus:ring-blue-500"
                              />
                              <span className="text-sm text-slate-700 dark:text-slate-300">{tag}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>
                <div className="flex gap-3 mt-4">
                  <button
                    onClick={addPosition}
                    className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                  >
                    Add Position
                  </button>
                  <button
                    onClick={() => {
                      setShowAddPosition(false);
                    }}
                    className="px-6 py-2 bg-slate-200 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-300 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Edit Position Form */}
            {showEditPosition && editingPosition && (
              <div className="bg-amber-50 dark:bg-amber-900/20 rounded-xl shadow-sm p-6 border-2 border-amber-300 dark:border-amber-700">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-semibold text-amber-900 dark:text-amber-100">✏️ Edit Position</h3>
                  <button
                    onClick={() => {
                      setShowEditPosition(false);
                      setEditingPosition(null);
                      setNewPosition({ symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: [], quantity: '', avgPrice: '', currentPrice: '', totalValue: '', currency: '' });
                    }}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Asset Type */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Asset Type *</label>
                    <select
                      value={newPosition.type}
                      onChange={(e) => setNewPosition({ ...newPosition, type: e.target.value })}
                      className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                    >
                      {assetTypes.map(type => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                  </div>

                  {/* Conditional fields based on type */}
                  {newPosition.type === 'Cash' || newPosition.type === 'Crypto' ? (
                    <>
                      {/* Name for Cash/Crypto */}
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Name *</label>
                        <input
                          type="text"
                          placeholder={newPosition.type === 'Cash' ? 'e.g., Savings Account' : 'e.g., Bitcoin'}
                          value={newPosition.name}
                          onChange={(e) => setNewPosition({ ...newPosition, name: e.target.value })}
                          className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                        />
                      </div>

                      {newPosition.type === 'Crypto' && (
                        <div>
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Symbol <span className="font-normal text-slate-400">(optional)</span>
                          </label>
                          <input
                            type="text"
                            placeholder="e.g., BTC, ETH.CRYPTO or IBIT.US"
                            value={newPosition.symbol}
                            onChange={(e) => setNewPosition({ ...newPosition, symbol: e.target.value.toUpperCase() })}
                            className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                          />
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {isCryptoFund(newPosition)
                              ? 'Exchange-listed crypto fund: priced automatically, like a stock.'
                              : 'BTC or BTC.CRYPTO = the coin itself, tracked by total value. For a crypto ETF/ETP add its exchange (e.g. IBIT.US, BTCE.DE) to get live prices.'}
                          </p>
                        </div>
                      )}

                      {renderCurrencySelect('focus:ring-amber-500')}

                      {/* Total Value for Cash/Crypto */}
                      {isCryptoFund(newPosition) ? (
                        <>
                          <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Quantity *</label>
                            <input
                              type="number"
                              placeholder="0"
                              value={newPosition.quantity}
                              onChange={(e) => setNewPosition({ ...newPosition, quantity: e.target.value })}
                              className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Average Price ({formCurrency}) *</label>
                            <input
                              type="number"
                              placeholder="0.00"
                              value={newPosition.avgPrice}
                              onChange={(e) => setNewPosition({ ...newPosition, avgPrice: e.target.value })}
                              className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Current Price ({formCurrency})</label>
                            <input
                              type="number"
                              placeholder="Optional · fetched automatically"
                              value={newPosition.currentPrice}
                              onChange={(e) => setNewPosition({ ...newPosition, currentPrice: e.target.value })}
                              className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                            />
                          </div>
                        </>
                      ) : (
                        <div>
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Total Value ({formCurrency}) *</label>
                          <input
                            type="number"
                            placeholder="0.00"
                            value={newPosition.totalValue}
                            onChange={(e) => setNewPosition({ ...newPosition, totalValue: e.target.value })}
                            className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                          />
                        </div>
                      )}

                      {/* Tags for Cash/Crypto */}
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Tags (optional)</label>
                        <div className="flex gap-3">
                          {availableTags.map(tag => (
                            <label key={tag} className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={newPosition.tags.includes(tag)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setNewPosition({ ...newPosition, tags: [...newPosition.tags, tag] });
                                  } else {
                                    setNewPosition({ ...newPosition, tags: newPosition.tags.filter(t => t !== tag) });
                                  }
                                }}
                                className="w-4 h-4 text-amber-600 border-slate-300 dark:border-slate-600 rounded focus:ring-amber-500"
                              />
                              <span className="text-sm text-slate-700 dark:text-slate-300">{tag}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Symbol for Stocks/ETFs/etc */}
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Symbol (optional)
                        </label>
                        <input
                          type="text"
                          placeholder="e.g., AAPL.US, PKO.PL"
                          value={newPosition.symbol}
                          onChange={(e) => setNewPosition({ ...newPosition, symbol: e.target.value.toUpperCase() })}
                          className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                        />
                      </div>

                      {/* Name */}
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Name *</label>
                        <input
                          type="text"
                          placeholder="e.g., Apple Inc."
                          value={newPosition.name}
                          onChange={(e) => setNewPosition({ ...newPosition, name: e.target.value })}
                          className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                        />
                      </div>

                      {/* Sub-Type (for Precious Metals) */}
                      {newPosition.type === 'Precious Metals' && (
                        <div>
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Metal Type</label>
                          <select
                            value={newPosition.subType}
                            onChange={(e) => setNewPosition({ ...newPosition, subType: e.target.value })}
                            className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                          >
                            <option value="">Select metal...</option>
                            {preciousMetalsSubTypes.map(subType => (
                              <option key={subType} value={subType}>{subType}</option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Quantity */}
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Quantity *</label>
                        <input
                          type="number"
                          placeholder="0"
                          value={newPosition.quantity}
                          onChange={(e) => setNewPosition({ ...newPosition, quantity: e.target.value })}
                          className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                        />
                      </div>

                      {renderCurrencySelect('focus:ring-amber-500')}

                      {/* Average Price */}
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Avg Price ({formCurrency}) *
                        </label>
                        <input
                          type="number"
                          placeholder="0.00"
                          value={newPosition.avgPrice}
                          onChange={(e) => setNewPosition({ ...newPosition, avgPrice: e.target.value })}
                          className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                        />
                      </div>

                      {/* Current Price */}
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Current Price ({formCurrency})
                        </label>
                        <input
                          type="number"
                          placeholder="Optional"
                          value={newPosition.currentPrice}
                          onChange={(e) => setNewPosition({ ...newPosition, currentPrice: e.target.value })}
                          className="w-full px-4 py-2 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                        />
                      </div>

                      {/* Tags */}
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Tags (optional)</label>
                        <div className="flex gap-3">
                          {availableTags.map(tag => (
                            <label key={tag} className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={newPosition.tags.includes(tag)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setNewPosition({ ...newPosition, tags: [...newPosition.tags, tag] });
                                  } else {
                                    setNewPosition({ ...newPosition, tags: newPosition.tags.filter(t => t !== tag) });
                                  }
                                }}
                                className="w-4 h-4 text-amber-600 border-slate-300 dark:border-slate-600 rounded focus:ring-amber-500"
                              />
                              <span className="text-sm text-slate-700 dark:text-slate-300">{tag}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex gap-3 mt-6">
                  <button
                    onClick={updatePosition}
                    className="px-6 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors font-medium"
                  >
                    Update Position
                  </button>
                  <button
                    onClick={() => {
                      setShowEditPosition(false);
                      setEditingPosition(null);
                      setNewPosition({ symbol: '', name: '', type: 'Stocks (Global)', subType: '', tags: [], quantity: '', avgPrice: '', currentPrice: '', totalValue: '', currency: '' });
                    }}
                    className="px-6 py-2 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mb-4">
                <div className="flex items-start gap-3">
                  <span className="text-blue-600 dark:text-blue-400 text-xl">💡</span>
                  <div className="text-sm text-blue-800 dark:text-blue-200">
                    <p className="mb-2">
                      <strong>Symbol Format:</strong> Enter symbols manually in format: SYMBOL.EXCHANGE
                    </p>
                    <p className="text-xs text-blue-700 dark:text-blue-300 mb-1">
                      • <strong>US stocks/ETFs:</strong> AAPL.US, GLD.US, SPY.US (prices in USD 💵)<br/>
                      • <strong>Polish stocks:</strong> PKO.PL, CDR.PL (prices in PLN 🇵🇱)<br/>
                      • <strong>UK stocks/ETFs:</strong> ISLN.UK, GDXJ.UK, BP.UK (prices in GBP; pence are converted)<br/>
                      • <strong>German / Italian listings:</strong> SAP.DE, ENI.MI (prices in EUR)<br/>
                      • <strong>Crypto:</strong> choose the Crypto type. Coins (BTC, ETH.CRYPTO or no symbol) are tracked by total value; crypto ETFs/ETPs with an exchange (IBIT.US, BTCE.DE) get quantity and live prices<br/>
                      • Stock and ETF prices are fetched automatically from Finnhub/Yahoo Finance
                    </p>
                    <p className="text-xs text-green-700 dark:text-green-400 mt-2">
                      <strong>💰 Currency:</strong> pick it in the form (suggested from the symbol) and enter prices in that currency
                    </p>
                    {Object.keys(priceData).length > 0 && (
                      <p className="text-xs text-green-700 dark:text-green-400 mt-2">
                        ✅ Successfully fetched prices for {Object.keys(priceData).length} position(s)
                      </p>
                    )}
                  </div>
                </div>
              </div>
              
              {/* Desktop Table View - Hidden on Mobile */}
              <div className="hidden md:block overflow-x-auto table-container">
                <table className="w-full min-w-[900px]">
                  <thead className="bg-slate-100 dark:bg-slate-700 border-b border-slate-200">
                    <tr>
                      <th 
                        onClick={() => sortPositions('portfolioPercent')}
                        className="px-4 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center justify-end gap-1 text-[10px]">
                          % Port.
                          {sortConfig.key === 'portfolioPercent' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('symbol')}
                        className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center gap-1">
                          Symbol
                          {sortConfig.key === 'symbol' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('name')}
                        className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center gap-1">
                          Name
                          {sortConfig.key === 'name' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('type')}
                        className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center gap-1">
                          Type
                          {sortConfig.key === 'type' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('subType')}
                        className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center gap-1">
                          Sub-Type
                          {sortConfig.key === 'subType' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('tags')}
                        className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center gap-1">
                          Tags
                          {sortConfig.key === 'tags' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('quantity')}
                        className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center justify-end gap-1">
                          Quantity
                          {sortConfig.key === 'quantity' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('currentPrice')}
                        className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center justify-end gap-1">
                          Current Price
                          {sortConfig.key === 'currentPrice' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('totalValue')}
                        className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center justify-end gap-1">
                          Total Value
                          {sortConfig.key === 'totalValue' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => sortPositions('change24h')}
                        className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase cursor-pointer hover:text-slate-900 dark:hover:text-slate-200 select-none"
                      >
                        <div className="flex items-center justify-end gap-1">
                          24h Change
                          {sortConfig.key === 'change24h' && (
                            <span>{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </div>
                      </th>
                      <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(() => {
                      // Calculate total portfolio value for percentage calculations (all in PLN)
                      const totalPortfolioValue = displayPositions.reduce((sum, p) => {
                        const valueNative = p.quantity * p.currentPrice;
                        const isPLN = getCurrency(p) === 'PLN';
                        const valuePLN = toPLN(valueNative, p);
                        return sum + valuePLN;
                      }, 0);
                      
                      return getSortedPositions(positions).map(pos => {
                      const totalValue = pos.quantity * pos.currentPrice;
                      const priceInfo = displayPriceData[pos.symbol];
                      const change24h = priceInfo?.change24h || 0;
                      const hasRealPrice = !!priceInfo;
                      
                      return (
                        <tr key={pos.id} className="hover:bg-slate-100 dark:hover:bg-slate-700">
                          <td className="px-4 py-4 text-xs text-right">
                            {(() => {
                              // Convert position value to PLN for consistent percentage
                              const isPLN = getCurrency(pos) === 'PLN';
                              const valuePLN = toPLN(totalValue, pos);
                              const portfolioPercent = totalPortfolioValue > 0 ? (valuePLN / totalPortfolioValue * 100) : 0;
                              return (
                                <div className="font-medium text-slate-700 dark:text-slate-300">
                                  {portfolioPercent.toFixed(2)}%
                                </div>
                              );
                            })()}
                          </td>
                              <td className="px-6 py-4 text-sm font-medium text-slate-900 dark:text-slate-50">
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() => analyzePosition(pos)}
                                    disabled={analyzingPosition === pos.id}
                                    className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed font-semibold"
                                    title="Click for AI Analysis"
                                  >
                                    {pos.symbol || '-'}
                                  </button>
                                  {pos.symbol && pos.symbol !== '-' && !isValueOnly(pos) && (
                                    <button
                                      onClick={() => {
                                        setSelectedStockSymbol(pos.symbol);
                                        setStockNewsPanelOpen(true);
                                        fetchStockNews(pos.symbol);
                                      }}
                                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                                      title={`View news for ${pos.symbol}`}
                                    >
                                      <svg className="w-4 h-4 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                                      </svg>
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="px-6 py-4 text-sm text-slate-600 dark:text-slate-400">{pos.name}</td>
                              <td className="px-6 py-4 text-sm text-slate-700 dark:text-slate-300">
                                {pos.type}
                              </td>
                              <td className="px-6 py-4 text-sm text-slate-600 dark:text-slate-400">
                                {pos.type === 'Precious Metals' && pos.subType ? (
                                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${getSubTypeColors(pos.subType)}`}>
                                    {pos.subType}
                                  </span>
                                ) : (
                                  <span className="text-xs text-slate-400">-</span>
                                )}
                              </td>
                              <td className="px-6 py-4 text-sm text-slate-600 dark:text-slate-400">
                                {pos.tags && pos.tags.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {pos.tags.map(tag => (
                                      <span key={tag} className="px-2 py-1 rounded-full text-xs font-medium bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300">
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-400">-</span>
                                )}
                              </td>
                              <td className="px-6 py-4 text-sm text-slate-900 dark:text-slate-50 text-right">
                                {isValueOnly(pos) ? '-' : pos.quantity}
                              </td>
                              <td className="px-6 py-4 text-sm text-slate-900 dark:text-slate-50 text-right">
                                <div className="flex items-center justify-end gap-1">
                                  {isValueOnly(pos) ? '-' : 
                                    withCurrency(pos.currentPrice.toFixed(2), getCurrency(pos))
                                  }
                                  {hasRealPrice && !isValueOnly(pos) && (
                                    <span className="text-xs text-green-600" title="Live price">●</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-6 py-4 text-sm font-medium text-slate-900 dark:text-slate-50 text-right">
                                {(() => {
                                  const isPLN = getCurrency(pos) === 'PLN';
                                  const valuePLN = toPLN(totalValue, pos);
                                  return (
                                    <>
                                      <div>{valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN</div>
                                      <div className="mt-0.5 font-normal whitespace-nowrap">{renderTaxHint(pos)}</div>
                                    </>
                                  );
                                })()}
                              </td>
                              <td className="px-6 py-4 text-sm text-right">
                                {isValueOnly(pos) ? (
                                  <span className="text-xs text-slate-400">-</span>
                                ) : (
                                  <>
                                    <div className={`font-medium flex items-center justify-end gap-1 ${change24h >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                      {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
                                      {hasRealPrice && (
                                        <span className="inline-block w-2 h-2 bg-green-500 rounded-full animate-pulse" title="Live price"></span>
                                      )}
                                    </div>
                                    <div className="text-xs text-slate-500 dark:text-slate-400">
                                      {hasRealPrice ? '24h change' : 'No data'}
                                    </div>
                                  </>
                                )}
                              </td>
                              <td className="px-6 py-4 text-sm text-right">
                                <div className="flex gap-2 justify-end flex-wrap">
                                  <button
                                    onClick={() => startEditPosition(pos)}
                                    className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 font-medium min-h-[44px]"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    onClick={() => deletePosition(pos.id)}
                                    className="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300 font-medium min-h-[44px]"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </td>
                          
                        </tr>
                      );
                    });
                  })()}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View - Shown only on Mobile */}
              <div className="md:hidden space-y-3">
                {(() => {
                  // Calculate total portfolio value (same logic as desktop)
                  const totalPortfolioValue = displayPositions.reduce((sum, p) => {
                    const valueNative = p.quantity * p.currentPrice;
                    const isPLN = getCurrency(p) === 'PLN';
                    const valuePLN = toPLN(valueNative, p);
                    return sum + valuePLN;
                  }, 0);
                  
                  return getSortedPositions(positions).map(pos => {
                    const totalValue = pos.quantity * pos.currentPrice;
                    const priceInfo = displayPriceData[pos.symbol];
                    const change24h = priceInfo?.change24h || 0;
                    const hasRealPrice = !!priceInfo;
                    const isPLN = getCurrency(pos) === 'PLN';
                    const valuePLN = toPLN(totalValue, pos);
                    const percentOfPortfolio = totalPortfolioValue > 0 ? (valuePLN / totalPortfolioValue * 100) : 0;
                    
                    return (
                      <div key={pos.id} className="bg-white dark:bg-slate-700 rounded-lg shadow-sm border border-slate-200 dark:border-slate-600 p-4">
                        {/* Header Row: Symbol/Name and Portfolio % */}
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              {pos.symbol ? (
                                <button
                                  onClick={() => analyzePosition(pos)}
                                  disabled={analyzingPosition === pos.id}
                                  className="text-lg font-bold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
                                >
                                  {pos.symbol}
                                </button>
                              ) : (
                                <span className="text-lg font-bold text-slate-700 dark:text-slate-300">-</span>
                              )}
                              {pos.symbol && pos.symbol !== '-' && !isValueOnly(pos) && (
                                <button
                                  onClick={() => {
                                    setSelectedStockSymbol(pos.symbol);
                                    setStockNewsPanelOpen(true);
                                    fetchStockNews(pos.symbol);
                                  }}
                                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-600"
                                  title={`View news for ${pos.symbol}`}
                                >
                                  <svg className="w-4 h-4 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                                  </svg>
                                </button>
                              )}
                            </div>
                            <div className="text-sm text-slate-600 dark:text-slate-400">{pos.name}</div>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-600 text-slate-700 dark:text-slate-300">
                                {pos.type}
                              </span>
                              {pos.type === 'Precious Metals' && pos.subType && (
                                <span className={`text-xs px-2 py-0.5 rounded-full ${getSubTypeColors(pos.subType)}`}>
                                  {pos.subType}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-xs text-slate-500 dark:text-slate-400">Portfolio %</div>
                            <div className="text-lg font-bold text-slate-800 dark:text-slate-100">
                              {percentOfPortfolio.toFixed(1)}%
                            </div>
                          </div>
                        </div>

                        {/* Tags */}
                        {pos.tags && pos.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mb-3">
                            {pos.tags.map(tag => (
                              <span key={tag} className="text-xs px-2 py-1 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300">
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Stats Grid */}
                        <div className="grid grid-cols-2 gap-3 mb-3 pb-3 border-b border-slate-200 dark:border-slate-600">
                          {/* Quantity */}
                          {!isValueOnly(pos) && (
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Quantity</div>
                              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">{pos.quantity}</div>
                            </div>
                          )}
                          
                          {/* Current Price */}
                          {!isValueOnly(pos) && (
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Current Price</div>
                              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1">
                                {withCurrency(pos.currentPrice.toFixed(2), getCurrency(pos))}
                                {hasRealPrice && <span className="text-xs text-green-600">●</span>}
                              </div>
                            </div>
                          )}
                          
                          {/* Avg Price */}
                          {!isValueOnly(pos) && (
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Avg Price</div>
                              <div className="text-sm font-semibold text-slate-600 dark:text-slate-400">
                                {withCurrency(pos.avgPrice.toFixed(2), getCurrency(pos))}
                              </div>
                            </div>
                          )}
                          
                          {/* 24h Change */}
                          {!isValueOnly(pos) && (
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">24h Change</div>
                              <div className={`text-sm font-semibold flex items-center gap-1 ${change24h >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
                                {hasRealPrice && <span className="inline-block w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Total Value - Prominent */}
                        <div className="bg-slate-50 dark:bg-slate-800 rounded-lg p-3 mb-3">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Total Value</span>
                            <span className="text-xl font-bold text-slate-900 dark:text-slate-50">
                              {valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                            </span>
                          </div>
                          {pos.type !== 'Cash' && (
                            <div className="mt-1 text-right">{renderTaxHint(pos)}</div>
                          )}
                        </div>

                        {/* Action Buttons */}
                        <div className="flex gap-2">
                          <button
                            onClick={() => startEditPosition(pos)}
                            className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium text-sm"
                          >
                            ✏️ Edit
                          </button>
                          <button
                            onClick={() => deletePosition(pos.id)}
                            className="flex-1 py-2.5 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium text-sm"
                          >
                            🗑️ Delete
                          </button>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        )}

        {/* Value Tracker Tab */}
        {activeTab === 'dividends' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Dividend Tracker</h2>
              <button
                onClick={fetchDividends}
                disabled={loadingDividends}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loadingDividends ? '⏳ Loading...' : '🔄 Refresh Dividends'}
              </button>
            </div>

            {/* Info banner */}
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <span className="text-blue-600 dark:text-blue-400 text-xl">ℹ️</span>
                <div className="text-sm text-blue-800 dark:text-blue-200">
                  <strong>Note:</strong> Dividend data is powered by <strong>Alpha Vantage API</strong> and includes upcoming dividend dates. 
                  Polish stocks (.PL) are currently excluded as we don't have reliable dividend API coverage for them. 
                  For Polish stocks, please check company investor relations pages for official dividend announcements.
                </div>
              </div>
            </div>

            {/* Upcoming Dividends Summary */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Upcoming Dividends (Next 90 Days)</h3>
              <div className="space-y-4">
                {(() => {
                  const today = new Date();
                  const next90Days = new Date();
                  next90Days.setDate(today.getDate() + 90);
                  
                  // Collect all upcoming dividends
                  const upcomingDividends = [];
                  Object.entries(displayDividendData).forEach(([symbol, data]) => {
                    if (data.nextDividend) {
                      const exDate = new Date(data.nextDividend.exDividendDate);
                      if (exDate >= today && exDate <= next90Days) {
                        const position = displayPositions.find(p => p.symbol === symbol);
                        upcomingDividends.push({
                          symbol,
                          position,
                          dividend: data.nextDividend,
                          exDate,
                          estimatedPayout: (data.nextDividend.amount || 0) * (position?.quantity || 0)
                        });
                      }
                    }
                  });
                  
                  // Sort by ex-dividend date
                  upcomingDividends.sort((a, b) => a.exDate - b.exDate);
                  
                  const totalExpected = upcomingDividends.reduce((sum, d) => sum + toPLN(d.estimatedPayout, d.position || 'USD'), 0);
                  
                  return (
                    <>
                      {upcomingDividends.length > 0 ? (
                        <>
                          <div className="bg-gradient-to-r from-green-500 to-green-600 rounded-lg p-4 text-white">
                            <div className="text-sm opacity-90 mb-1">Total Expected (Next 90 Days)</div>
                            <div className="text-3xl font-bold">
                              {totalExpected.toFixed(2)} PLN
                            </div>
                          </div>
                          
                          <div className="space-y-2">
                            {upcomingDividends.map((item, idx) => (
                              <div key={idx} className="flex items-center justify-between p-4 bg-slate-100 dark:bg-slate-700 rounded-lg">
                                <div className="flex-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-100">{item.symbol}</div>
                                  <div className="text-sm text-slate-600 dark:text-slate-400">{item.position?.name}</div>
                                </div>
                                <div className="text-center px-4">
                                  <div className="text-sm text-slate-600 dark:text-slate-400">Ex-Date</div>
                                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                                    {item.dividend.exDividendDate}
                                    {item.dividend.estimated && (
                                      <span className="ml-1 text-xs text-slate-500 dark:text-slate-400">(Est.)</span>
                                    )}
                                  </div>
                                </div>
                                <div className="text-center px-4">
                                  <div className="text-sm text-slate-600 dark:text-slate-400">Per Share</div>
                                  <div className="font-semibold text-slate-800 dark:text-slate-100">{withCurrency(item.dividend.amount?.toFixed(4), item.position ? getCurrency(item.position) : 'USD')}</div>
                                </div>
                                <div className="text-center px-4">
                                  <div className="text-sm text-slate-600 dark:text-slate-400">Shares</div>
                                  <div className="font-semibold text-slate-800 dark:text-slate-100">{item.position?.quantity}</div>
                                </div>
                                <div className="text-right">
                                  <div className="text-sm text-slate-600 dark:text-slate-400">Expected</div>
                                  <div className="font-bold text-green-600 dark:text-green-400">{withCurrency(item.estimatedPayout.toFixed(2), item.position ? getCurrency(item.position) : 'USD')}</div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400">{toPLN(item.estimatedPayout, item.position || 'USD').toFixed(2)} PLN</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </>
                      ) : (
                        <div className="text-center py-8 text-slate-500 dark:text-slate-400">
                          {Object.keys(dividendData).length === 0 
                            ? 'Click "Refresh Dividends" to load dividend data'
                            : 'No upcoming dividends in the next 90 days'
                          }
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>

            {/* All Positions with Dividend Info */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Dividend Overview</h3>
              
              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-100 dark:bg-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Symbol</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Name</th>
                      <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Shares</th>
                      <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Annual Dividend</th>
                      <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Yield %</th>
                      <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Annual Income</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Next Ex-Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {displayPositions.filter(p => p.type === 'Stocks (Global)' || p.type === 'Stocks (PL)' || p.type === 'Precious Metals').map(pos => {
                      const divData = displayDividendData[pos.symbol];
                      const annualIncome = divData ? divData.annualDividend * pos.quantity : 0;
                      
                      return (
                        <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-700">
                          <td className="px-6 py-4 text-sm font-medium text-slate-900 dark:text-slate-50">
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => fetchDividendHistory(pos.symbol, pos)}
                                className="text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                                title="View dividend history"
                              >
                                {pos.symbol}
                              </button>
                              <button
                                onClick={() => {
                                  setSelectedStockSymbol(pos.symbol);
                                  setStockNewsPanelOpen(true);
                                  fetchStockNews(pos.symbol);
                                }}
                                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                                title={`View news for ${pos.symbol}`}
                              >
                                <svg className="w-4 h-4 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                                </svg>
                              </button>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-sm text-slate-600 dark:text-slate-400">{pos.name}</td>
                          <td className="px-6 py-4 text-sm text-slate-900 dark:text-slate-50 text-right">{pos.quantity}</td>
                          <td className="px-6 py-4 text-sm text-slate-900 dark:text-slate-50 text-right">
                            {divData ? withCurrency(divData.annualDividend.toFixed(2), getCurrency(pos)) : '-'}
                          </td>
                          <td className="px-6 py-4 text-sm text-right">
                            {divData && divData.dividendYield > 0 ? (
                              <span className="font-medium text-green-600 dark:text-green-400">
                                {divData.dividendYield.toFixed(2)}%
                              </span>
                            ) : '-'}
                          </td>
                          <td className="px-6 py-4 text-sm text-right">
                            {annualIncome > 0 ? (
                              <>
                                <div className="font-semibold text-slate-900 dark:text-slate-50">{withCurrency(annualIncome.toFixed(2), getCurrency(pos))}</div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">{toPLN(annualIncome, pos).toFixed(2)} PLN</div>
                              </>
                            ) : '-'}
                          </td>
                          <td className="px-6 py-4 text-sm text-slate-600 dark:text-slate-400">
                            {divData?.nextDividend ? divData.nextDividend.exDividendDate : '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden space-y-3">
                {displayPositions.filter(p => p.type === 'Stocks (Global)' || p.type === 'Stocks (PL)' || p.type === 'Precious Metals').map(pos => {
                  const divData = displayDividendData[pos.symbol];
                  const annualIncome = divData ? divData.annualDividend * pos.quantity : 0;
                  
                  return (
                    <div key={pos.id} className="bg-white dark:bg-slate-700 rounded-lg shadow-sm border border-slate-200 dark:border-slate-600 p-4">
                      {/* Header */}
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <button
                              onClick={() => fetchDividendHistory(pos.symbol, pos)}
                              className="text-lg font-bold text-blue-600 dark:text-blue-400 hover:underline"
                              title="View dividend history"
                            >
                              {pos.symbol}
                            </button>
                            <button
                              onClick={() => {
                                setSelectedStockSymbol(pos.symbol);
                                setStockNewsPanelOpen(true);
                                fetchStockNews(pos.symbol);
                              }}
                              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-600"
                              title={`View news for ${pos.symbol}`}
                            >
                              <svg className="w-4 h-4 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                              </svg>
                            </button>
                          </div>
                          <div className="text-sm text-slate-600 dark:text-slate-400">{pos.name}</div>
                        </div>
                      </div>

                      {/* Stats Grid */}
                      <div className="grid grid-cols-2 gap-3 mb-3">
                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Shares</div>
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">{pos.quantity}</div>
                        </div>
                        
                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Yield</div>
                          {divData && divData.dividendYield > 0 ? (
                            <div className="text-sm font-semibold text-green-600 dark:text-green-400">
                              {divData.dividendYield.toFixed(2)}%
                            </div>
                          ) : (
                            <div className="text-sm text-slate-400">-</div>
                          )}
                        </div>
                        
                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Annual Dividend</div>
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                            {divData ? withCurrency(divData.annualDividend.toFixed(2), getCurrency(pos)) : '-'}
                          </div>
                        </div>
                        
                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Next Ex-Date</div>
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                            {divData?.nextDividend ? divData.nextDividend.exDividendDate : '-'}
                          </div>
                        </div>
                      </div>

                      {/* Annual Income - Highlighted */}
                      {annualIncome > 0 && (
                        <div className="bg-green-50 dark:bg-green-900/20 rounded-lg p-3 border border-green-200 dark:border-green-800">
                          <div className="text-xs text-green-700 dark:text-green-300 mb-1">Annual Income</div>
                          <div className="text-lg font-bold text-green-700 dark:text-green-300">
                            {withCurrency(annualIncome.toFixed(2), getCurrency(pos))}
                          </div>
                          <div className="text-xs text-green-600 dark:text-green-400">
                            {toPLN(annualIncome, pos).toFixed(2)} PLN
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Watchlist Tab */}
        {activeTab === 'watchlist' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-4">
              <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Watchlist</h2>
              <button
                onClick={fetchWatchlistPrices}
                disabled={loadingWatchlistPrices || displayWatchlist.length === 0}
                className="px-4 py-2 bg-blue-600 dark:bg-blue-700 text-white rounded-lg hover:bg-blue-700 dark:hover:bg-blue-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm min-h-[44px]"
              >
                {loadingWatchlistPrices ? '⏳ Loading...' : '🔄 Refresh Prices'}
              </button>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Add to Watchlist</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <input
                  type="text"
                  placeholder="Symbol (e.g., AAPL)"
                  value={newWatchlistItem.symbol}
                  onChange={(e) => setNewWatchlistItem({ ...newWatchlistItem, symbol: e.target.value })}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  placeholder="Name *"
                  value={newWatchlistItem.name}
                  onChange={(e) => setNewWatchlistItem({ ...newWatchlistItem, name: e.target.value })}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                />
                <select
                  value={newWatchlistItem.type}
                  onChange={(e) => setNewWatchlistItem({ ...newWatchlistItem, type: e.target.value })}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                >
                  {assetTypes.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
                <button
                  onClick={addWatchlistItem}
                  className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors font-medium min-h-[44px]"
                >
                  ➕ Add
                </button>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700">
              {displayWatchlist.length === 0 ? (
                <div className="p-12 text-center">
                  <p className="text-slate-500 dark:text-slate-400 text-lg">📋 Your watchlist is empty</p>
                  <p className="text-slate-400 dark:text-slate-500 text-sm mt-2">Add stocks to track prices</p>
                </div>
              ) : (
                <>
                  {/* Desktop Table View */}
                  <div className="hidden md:block overflow-x-auto table-container">
                    <table className="w-full min-w-[900px]">
                    <thead className="bg-slate-100 dark:bg-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Symbol</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Name</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Type</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Current Price</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">24h Change</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayWatchlist.map(item => {
                        const priceInfo = displayWatchlistPriceData[item.symbol];
                        const currentPrice = priceInfo?.currentPrice || item.currentPrice || 0;
                        const change24h = priceInfo?.change24h || item.change24h || 0;
                        const hasRealPrice = !!priceInfo;
                        const isEditing = editingWatchlistItem === item.id;

                        return (
                          <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-700">
                            {isEditing ? (
                              <td className="px-6 py-4" colSpan="6">
                                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                                  <input
                                    type="text"
                                    value={item.symbol}
                                    onChange={(e) => updateWatchlistItem(item.id, 'symbol', e.target.value.toUpperCase())}
                                    className="px-4 py-2 border rounded-lg bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                                    placeholder="Symbol"
                                  />
                                  <input
                                    type="text"
                                    value={item.name}
                                    onChange={(e) => updateWatchlistItem(item.id, 'name', e.target.value)}
                                    className="px-4 py-2 border rounded-lg bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                                    placeholder="Name"
                                  />
                                  <select
                                    value={item.type}
                                    onChange={(e) => updateWatchlistItem(item.id, 'type', e.target.value)}
                                    className="px-4 py-2 border rounded-lg bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                                  >
                                    {assetTypes.map(type => (
                                      <option key={type} value={type}>{type}</option>
                                    ))}
                                  </select>
                                  <button
                                    onClick={() => saveWatchlistItem(item.id)}
                                    className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                                  >
                                    Save
                                  </button>
                                  <button
                                    onClick={cancelWatchlistEdit}
                                    className="px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </td>
                            ) : (
                              <>
                                <td className="px-6 py-4 text-sm font-medium text-slate-900 dark:text-slate-50">
                                  <div className="flex items-center gap-2">
                                    <button
                                      onClick={() => analyzePosition(item)}
                                      className="text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                                      title="AI Analysis"
                                    >
                                      {item.symbol || '-'}
                                    </button>
                                    {item.symbol && item.symbol !== '-' && (
                                      <button
                                        onClick={() => {
                                          setSelectedStockSymbol(item.symbol);
                                          setStockNewsPanelOpen(true);
                                          fetchStockNews(item.symbol);
                                        }}
                                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                                        title={`View news for ${item.symbol}`}
                                      >
                                        <svg className="w-4 h-4 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                                        </svg>
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="px-6 py-4 text-sm text-slate-600 dark:text-slate-400">{item.name}</td>
                                <td className="px-6 py-4 text-sm text-slate-700 dark:text-slate-300">{item.type}</td>
                                <td className="px-6 py-4 text-sm text-slate-900 dark:text-slate-50 text-right">
                                  <div className="flex items-center justify-end gap-1">
                                    {currentPrice > 0 ? (
                                      <>
                                        {withCurrency(currentPrice.toFixed(2), getCurrency(item))}
                                        {hasRealPrice && (
                                          <span className="text-xs text-green-600">●</span>
                                        )}
                                      </>
                                    ) : '-'}
                                  </div>
                                </td>
                                <td className="px-6 py-4 text-sm text-right">
                                  {currentPrice > 0 ? (
                                    <div className={`font-medium ${change24h >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                      {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
                                    </div>
                                  ) : '-'}
                                </td>
                                <td className="px-6 py-4 text-sm text-right">
                                  <div className="flex gap-2 justify-end">
                                    <button
                                      onClick={() => startEditWatchlistItem(item)}
                                      className="text-blue-600 hover:text-blue-800 dark:text-blue-400 font-medium"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      onClick={() => deleteWatchlistItem(item.id)}
                                      className="text-red-600 hover:text-red-800 dark:text-red-400 font-medium"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card View - Shown only on Mobile */}
                <div className="md:hidden space-y-3">
                  {displayWatchlist.map(item => {
                    const priceInfo = displayWatchlistPriceData[item.symbol];
                    const currentPrice = priceInfo?.currentPrice || item.currentPrice || 0;
                    const change24h = priceInfo?.change24h || item.change24h || 0;
                    const hasRealPrice = !!priceInfo;
                    
                    return (
                      <div key={item.id} className="bg-white dark:bg-slate-700 rounded-lg shadow-sm border border-slate-200 dark:border-slate-600 p-4">
                        {/* Header Row: Symbol/Name */}
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <button
                                onClick={() => analyzePosition(item)}
                                className="text-lg font-bold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {item.symbol || '-'}
                              </button>
                              {item.symbol && item.symbol !== '-' && (
                                <button
                                  onClick={() => {
                                    setSelectedStockSymbol(item.symbol);
                                    setStockNewsPanelOpen(true);
                                    fetchStockNews(item.symbol);
                                  }}
                                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-600"
                                  title={`View news for ${item.symbol}`}
                                >
                                  <svg className="w-4 h-4 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                                  </svg>
                                </button>
                              )}
                            </div>
                            <div className="text-sm text-slate-600 dark:text-slate-400 mb-2">{item.name}</div>
                            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-600 text-slate-700 dark:text-slate-300">
                              {item.type}
                            </span>
                          </div>
                        </div>

                        {/* Price Info Grid */}
                        <div className="grid grid-cols-2 gap-3 mb-3 pb-3 border-b border-slate-200 dark:border-slate-600">
                          {/* Current Price */}
                          <div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">Current Price</div>
                            <div className="text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-1">
                              {currentPrice > 0 ? (
                                <>
                                  {withCurrency(currentPrice.toFixed(2), getCurrency(item))}
                                  {hasRealPrice && <span className="text-xs text-green-600">●</span>}
                                </>
                              ) : (
                                <span className="text-sm text-slate-400">-</span>
                              )}
                            </div>
                          </div>
                          
                          {/* 24h Change */}
                          <div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">24h Change</div>
                            {currentPrice > 0 ? (
                              <div className={`text-lg font-bold flex items-center gap-1 ${change24h >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
                                {hasRealPrice && <span className="inline-block w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>}
                              </div>
                            ) : (
                              <div className="text-sm text-slate-400">-</div>
                            )}
                          </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex gap-2">
                          <button
                            onClick={() => startEditWatchlistItem(item)}
                            className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium text-sm"
                          >
                            ✏️ Edit
                          </button>
                          <button
                            onClick={() => deleteWatchlistItem(item.id)}
                            className="flex-1 py-2.5 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium text-sm"
                          >
                            🗑️ Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Earnings Tab */}
        {activeTab === 'earnings' && (
          <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Earnings Calendar</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Upcoming earnings dates for your stock positions</p>
                </div>
                <button
                  onClick={fetchEarningsCalendar}
                  disabled={loadingEarnings}
                  className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loadingEarnings ? '⏳ Loading...' : '🔄 Refresh Earnings'}
                </button>
              </div>
              
              {/* Period Selector */}
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Time Period:</span>
                <div className="flex gap-2">
                  <button
                    onClick={() => setEarningsPeriod(30)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                      earningsPeriod === 30
                        ? 'bg-purple-600 text-white shadow-md'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600'
                    }`}
                  >
                    Next 30 Days
                  </button>
                  <button
                    onClick={() => setEarningsPeriod(60)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                      earningsPeriod === 60
                        ? 'bg-purple-600 text-white shadow-md'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600'
                    }`}
                  >
                    Next 60 Days
                  </button>
                  <button
                    onClick={() => setEarningsPeriod(120)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                      earningsPeriod === 120
                        ? 'bg-purple-600 text-white shadow-md'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600'
                    }`}
                  >
                    Next 120 Days
                  </button>
                </div>
              </div>
            </div>

            {/* Info banner */}
<div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <span className="text-blue-600 dark:text-blue-400 text-xl">ℹ️</span>
                <div className="text-sm text-blue-800 dark:text-blue-200">
                  <strong>Earnings Calendar:</strong> Displaying upcoming earnings reports for the next {earningsPeriod} days for both your <strong>positions</strong> and <strong>watchlist</strong> stocks. 
                  Watchlist items are highlighted with a blue background and 👀 badge to distinguish them from owned positions. 
                  Data includes earnings date, time (before/after market), and EPS estimates.
                  {earningsLastUpdated && (
                    <div className="mt-1 text-xs opacity-75">
                      Last updated: {new Date(earningsLastUpdated).toLocaleString('en-US', { 
                        month: 'short', 
                        day: 'numeric', 
                        hour: '2-digit', 
                        minute: '2-digit' 
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Earnings Summary */}
            {earningsData.length > 0 && (
              <div className="bg-gradient-to-r from-purple-500 to-purple-600 rounded-lg p-6 text-white shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="text-sm opacity-90 mb-1">Upcoming Earnings</div>
                    <div className="text-4xl font-bold">{earningsData.length}</div>
                    <div className="text-sm opacity-75 mt-1">Next {earningsPeriod} days</div>
                    
                    {/* Breakdown */}
                    <div className="flex items-center gap-4 mt-3 text-sm opacity-90">
                      <div className="flex items-center gap-1.5">
                        <div className="w-2 h-2 bg-white rounded-full"></div>
                        <span>{earningsData.filter(e => e.isPosition).length} Positions</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="w-2 h-2 bg-blue-200 rounded-full"></div>
                        <span>{earningsData.filter(e => e.isWatchlist).length} Watchlist</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-6xl opacity-20">📊</div>
                </div>
              </div>
            )}

            {/* Earnings List */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
                  Upcoming Earnings Reports
                </h3>
              </div>

              {loadingEarnings ? (
                <div className="p-12 text-center">
                  <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600"></div>
                  <p className="mt-4 text-slate-600 dark:text-slate-400">Loading earnings calendar...</p>
                </div>
              ) : earningsData.length === 0 ? (
                <div className="p-12 text-center">
                  <div className="text-6xl mb-4">📅</div>
                  <p className="text-slate-600 dark:text-slate-400 mb-2">No upcoming earnings found</p>
                  <p className="text-sm text-slate-500 dark:text-slate-500">
                    Click "Refresh Earnings" to fetch the latest data, or add stock positions to track their earnings.
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Table View */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full">
                    <thead className="bg-slate-100 dark:bg-slate-700">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-300 uppercase tracking-wider">Date</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-300 uppercase tracking-wider">Symbol</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-300 uppercase tracking-wider">Company</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-300 uppercase tracking-wider">Time</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-300 uppercase tracking-wider">EPS Estimate</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-300 uppercase tracking-wider">Position Value</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-slate-800 divide-y divide-slate-200 dark:divide-slate-700">
                      {(() => {
                        // Group earnings by date
                        const grouped = {};
                        earningsData.forEach(earning => {
                          if (!grouped[earning.date]) {
                            grouped[earning.date] = [];
                          }
                          grouped[earning.date].push(earning);
                        });

                        return Object.entries(grouped).map(([date, earnings]) => {
                          const earningDate = new Date(date);
                          const today = new Date();
                          today.setHours(0, 0, 0, 0);
                          const daysUntil = Math.ceil((earningDate - today) / (1000 * 60 * 60 * 24));
                          
                          return (
                            <React.Fragment key={date}>
                              {/* Date Header Row */}
                              <tr className="bg-slate-50 dark:bg-slate-700/50">
                                <td colSpan="7" className="px-6 py-3">
                                  <div className="flex items-center gap-3">
                                    <span className="text-lg">📅</span>
                                    <div>
                                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                                        {earningDate.toLocaleDateString('en-US', { 
                                          weekday: 'long', 
                                          month: 'long', 
                                          day: 'numeric', 
                                          year: 'numeric' 
                                        })}
                                      </div>
                                      <div className="text-xs text-slate-600 dark:text-slate-400">
                                        {daysUntil === 0 ? 'Today' : daysUntil === 1 ? 'Tomorrow' : `In ${daysUntil} days`}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                              
                              {/* Earnings for this date */}
                              {earnings.map((earning, idx) => {
                                const timeLabel = earning.hour === 'bmo' ? 'Before Market' : 
                                                 earning.hour === 'amc' ? 'After Market' : 
                                                 earning.hour === 'dmh' ? 'During Market' : 
                                                 'TBD';
                                
                                const timeEmoji = earning.hour === 'bmo' ? '🌅' : 
                                                 earning.hour === 'amc' ? '🌆' : 
                                                 earning.hour === 'dmh' ? '📊' : '⏰';
                                
                                return (
                                  <tr 
                                    key={idx} 
                                    className={`transition-colors ${
                                      earning.isWatchlist 
                                        ? 'bg-blue-50/50 dark:bg-blue-900/10 hover:bg-blue-100/70 dark:hover:bg-blue-900/20 border-l-4 border-blue-400 dark:border-blue-500' 
                                        : 'hover:bg-slate-50 dark:hover:bg-slate-700/30'
                                    }`}
                                  >
                                    <td className="px-6 py-4 whitespace-nowrap">
                                      {/* Empty for grouped display */}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                      <div className="flex items-center gap-2">
                                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                          {earning.symbol}
                                        </div>
                                        {earning.isWatchlist && (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-xs font-medium rounded-full border border-blue-300 dark:border-blue-700">
                                            👀 Watchlist
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="px-6 py-4">
                                      <div className="text-sm text-slate-800 dark:text-slate-200">
                                        {earning.positionName}
                                      </div>
                                      {earning.quantity && (
                                        <div className="text-xs text-slate-500 dark:text-slate-400">
                                          {earning.quantity} shares
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                      <div className="flex items-center gap-1.5">
                                        <span>{timeEmoji}</span>
                                        <span className="text-sm text-slate-700 dark:text-slate-300">{timeLabel}</span>
                                      </div>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-right">
                                      {earning.epsEstimate !== null && earning.epsEstimate !== undefined ? (
                                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                                          ${earning.epsEstimate.toFixed(2)}
                                        </div>
                                      ) : (
                                        <div className="text-slate-400 dark:text-slate-500 text-sm">N/A</div>
                                      )}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-right">
                                      {earning.totalValue ? (
                                        <div>
                                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                                            {withCurrency(earning.totalValue.toFixed(2), earning.valueCurrency)}
                                          </div>
                                          <div className="text-xs text-slate-500 dark:text-slate-400">
                                            {toPLN(earning.totalValue, earning.valueCurrency || 'USD').toFixed(2)} PLN
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="flex flex-col items-end">
                                          <div className="text-slate-400 dark:text-slate-500 text-sm">—</div>
                                          {earning.isWatchlist && (
                                            <div className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">
                                              Not owned
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </React.Fragment>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card View */}
                <div className="md:hidden space-y-4">
                  {(() => {
                    // Group earnings by date
                    const grouped = {};
                    earningsData.forEach(earning => {
                      if (!grouped[earning.date]) {
                        grouped[earning.date] = [];
                      }
                      grouped[earning.date].push(earning);
                    });

                    return Object.entries(grouped).map(([date, earnings]) => {
                      const earningDate = new Date(date);
                      const today = new Date();
                      today.setHours(0, 0, 0, 0);
                      const daysUntil = Math.ceil((earningDate - today) / (1000 * 60 * 60 * 24));
                      
                      return (
                        <div key={date} className="bg-slate-100 dark:bg-slate-700 rounded-lg p-3">
                          {/* Date Header */}
                          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-300 dark:border-slate-600">
                            <span className="text-lg">📅</span>
                            <div>
                              <div className="font-semibold text-slate-800 dark:text-slate-100">
                                {earningDate.toLocaleDateString('en-US', { 
                                  month: 'short', 
                                  day: 'numeric', 
                                  year: 'numeric' 
                                })}
                              </div>
                              <div className="text-xs text-slate-600 dark:text-slate-400">
                                {daysUntil === 0 ? 'Today' : daysUntil === 1 ? 'Tomorrow' : `In ${daysUntil} days`}
                              </div>
                            </div>
                          </div>

                          {/* Earnings Cards for this date */}
                          <div className="space-y-2">
                            {earnings.map((earning, idx) => {
                              const timeLabel = earning.hour === 'bmo' ? 'Before Market' : 
                                               earning.hour === 'amc' ? 'After Market' : 
                                               earning.hour === 'dmh' ? 'During Market' : 
                                               'TBD';
                              
                              const timeEmoji = earning.hour === 'bmo' ? '🌅' : 
                                               earning.hour === 'amc' ? '🌆' : 
                                               earning.hour === 'dmh' ? '📊' : '⏰';
                              
                              return (
                                <div 
                                  key={idx} 
                                  className={`rounded-lg p-3 ${
                                    earning.isWatchlist 
                                      ? 'bg-blue-50 dark:bg-blue-900/20 border-2 border-blue-300 dark:border-blue-700' 
                                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600'
                                  }`}
                                >
                                  {/* Symbol and Badge */}
                                  <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono font-bold text-lg text-slate-900 dark:text-slate-100">
                                        {earning.symbol}
                                      </span>
                                      {earning.isWatchlist && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-xs font-medium rounded-full">
                                          👀 Watchlist
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 text-sm text-slate-600 dark:text-slate-400">
                                      <span>{timeEmoji}</span>
                                      <span>{timeLabel.split(' ')[0]}</span>
                                    </div>
                                  </div>

                                  {/* Company Name */}
                                  <div className="text-sm text-slate-600 dark:text-slate-400 mb-3">
                                    {earning.positionName}
                                    {earning.quantity && (
                                      <span className="ml-2 text-xs">({earning.quantity} shares)</span>
                                    )}
                                  </div>

                                  {/* Stats Grid */}
                                  <div className="grid grid-cols-2 gap-3">
                                    <div>
                                      <div className="text-xs text-slate-500 dark:text-slate-400">EPS Estimate</div>
                                      {earning.epsEstimate !== null && earning.epsEstimate !== undefined ? (
                                        <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                                          ${earning.epsEstimate.toFixed(2)}
                                        </div>
                                      ) : (
                                        <div className="text-sm text-slate-400">N/A</div>
                                      )}
                                    </div>
                                    
                                    <div>
                                      <div className="text-xs text-slate-500 dark:text-slate-400">Position Value</div>
                                      {earning.totalValue ? (
                                        <div>
                                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                                            {withCurrency(earning.totalValue.toFixed(2), earning.valueCurrency)}
                                          </div>
                                          <div className="text-xs text-slate-500 dark:text-slate-400">
                                            {toPLN(earning.totalValue, earning.valueCurrency || 'USD').toFixed(2)} PLN
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="text-sm text-slate-400">
                                          {earning.isWatchlist ? 'Not owned' : '—'}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Calendar Tab */}
        {activeTab === 'calendar' && (
          <div className="space-y-6">
            {/* Header */}
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Calendar</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Track important dates and events</p>
              </div>
              <div className="flex items-center gap-3">
                {/* View Toggle */}
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-700 rounded-lg p-1">
                  <button
                    onClick={() => setCalendarView('list')}
                    className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                      calendarView === 'list'
                        ? 'bg-white dark:bg-slate-600 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    📋 List
                  </button>
                  <button
                    onClick={() => setCalendarView('grid')}
                    className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                      calendarView === 'grid'
                        ? 'bg-white dark:bg-slate-600 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    📅 Month
                  </button>
                </div>
                
                <button
                  onClick={() => {
                    setShowCalendarForm(true);
                    setEditingCalendarItem(null);
                    setNewCalendarItem({ type: 'Event', date: '', title: '', symbol: '', remarks: '' });
                  }}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                  <span>+</span> Add Calendar Item
                </button>
              </div>
            </div>

            {/* Add/Edit Calendar Item Form */}
            {showCalendarForm && (
              <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 border border-slate-200 dark:border-slate-700">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">
                  {editingCalendarItem ? 'Edit Calendar Item' : 'Add Calendar Item'}
                </h3>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Type */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Type <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={newCalendarItem.type}
                      onChange={(e) => setNewCalendarItem({ ...newCalendarItem, type: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                    >
                      <option value="Dividend">💰 Dividend</option>
                      <option value="Earning report">📊 Earning Report</option>
                      <option value="Event">📅 Event</option>
                      <option value="Other">📝 Other</option>
                    </select>
                  </div>

                  {/* Date */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      value={newCalendarItem.date}
                      onChange={(e) => setNewCalendarItem({ ...newCalendarItem, date: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {/* Title */}
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Title <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={newCalendarItem.title}
                      onChange={(e) => setNewCalendarItem({ ...newCalendarItem, title: e.target.value })}
                      placeholder="e.g., AAPL Dividend Payment, Q4 Earnings Call"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {/* Position Symbol (optional) */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Position Symbol (Optional)
                    </label>
                    <input
                      type="text"
                      value={newCalendarItem.symbol}
                      onChange={(e) => setNewCalendarItem({ ...newCalendarItem, symbol: e.target.value.toUpperCase() })}
                      placeholder="e.g., AAPL, MSFT"
                      list="position-symbols"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                    />
                    <datalist id="position-symbols">
                      {displayPositions.map(pos => (
                        <option key={pos.id} value={pos.symbol}>{pos.name}</option>
                      ))}
                    </datalist>
                  </div>

                  {/* Remarks (optional) */}
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Remarks (Optional)
                    </label>
                    <textarea
                      value={newCalendarItem.remarks}
                      onChange={(e) => setNewCalendarItem({ ...newCalendarItem, remarks: e.target.value })}
                      placeholder="Additional notes or details..."
                      rows={3}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                {/* Form Actions */}
                <div className="flex gap-3 mt-6">
                  <button
                    onClick={() => {
                      if (!newCalendarItem.date || !newCalendarItem.title) {
                        alert('Please fill in required fields (Type, Date, Title)');
                        return;
                      }
                      
                      if (editingCalendarItem) {
                        // Update existing item
                        setCalendarItems(calendarItems.map(item =>
                          item.id === editingCalendarItem.id
                            ? { ...newCalendarItem, id: editingCalendarItem.id }
                            : item
                        ));
                        console.log('✏️ Updated calendar item:', newCalendarItem.title);
                      } else {
                        // Add new item
                        const newItem = {
                          ...newCalendarItem,
                          id: Date.now().toString()
                        };
                        setCalendarItems([...calendarItems, newItem]);
                        console.log('➕ Added calendar item:', newItem.title);
                      }
                      
                      setShowCalendarForm(false);
                      setEditingCalendarItem(null);
                      setNewCalendarItem({ type: 'Event', date: '', title: '', symbol: '', remarks: '' });
                    }}
                    className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
                  >
                    {editingCalendarItem ? 'Update' : 'Add'} Item
                  </button>
                  <button
                    onClick={() => {
                      setShowCalendarForm(false);
                      setEditingCalendarItem(null);
                      setNewCalendarItem({ type: 'Event', date: '', title: '', symbol: '', remarks: '' });
                    }}
                    className="px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Calendar Items List View */}
            {calendarView === 'list' && (
              <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700">
                  <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
                    Upcoming Events ({calendarItems.length})
                  </h3>
                </div>

                {calendarItems.length === 0 ? (
                  <div className="p-12 text-center">
                    <div className="text-6xl mb-4">📅</div>
                    <p className="text-slate-600 dark:text-slate-400 mb-2">No calendar items yet</p>
                    <p className="text-sm text-slate-500 dark:text-slate-500">
                      Add your first event, dividend date, or earnings report to get started
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700">
                    {(() => {
                      // Sort calendar items by date (ascending)
                      const sortedItems = [...calendarItems].sort((a, b) => 
                        new Date(a.date) - new Date(b.date)
                      );
                      
                      // Group by month
                      const groupedByMonth = {};
                      sortedItems.forEach(item => {
                      const monthKey = new Date(item.date).toLocaleDateString('en-US', { 
                        year: 'numeric', 
                        month: 'long' 
                      });
                      if (!groupedByMonth[monthKey]) {
                        groupedByMonth[monthKey] = [];
                      }
                      groupedByMonth[monthKey].push(item);
                    });
                    
                    return Object.entries(groupedByMonth).map(([month, items]) => (
                      <div key={month}>
                        {/* Month Header */}
                        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-700/50">
                          <h4 className="font-semibold text-slate-700 dark:text-slate-300">{month}</h4>
                        </div>
                        
                        {/* Items for this month */}
                        {items.map(item => {
                          const itemDate = new Date(item.date);
                          const today = new Date();
                          today.setHours(0, 0, 0, 0);
                          itemDate.setHours(0, 0, 0, 0);
                          const isPast = itemDate < today;
                          const isToday = itemDate.getTime() === today.getTime();
                          const daysUntil = Math.ceil((itemDate - today) / (1000 * 60 * 60 * 24));
                          
                          // Type emoji
                          const typeEmoji = item.type === 'Dividend' ? '💰' :
                                           item.type === 'Earning report' ? '📊' :
                                           item.type === 'Event' ? '📅' : '📝';
                          
                          return (
                            <div 
                              key={item.id}
                              className={`px-6 py-4 hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors ${
                                isPast ? 'opacity-60' : ''
                              } ${isToday ? 'bg-blue-50 dark:bg-blue-900/20 border-l-4 border-blue-500' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-4">
                                <div className="flex-1">
                                  <div className="flex items-center gap-3 mb-2">
                                    <span className="text-2xl">{typeEmoji}</span>
                                    <div className="flex-1">
                                      <div className="flex items-center gap-2">
                                        <h4 className="font-semibold text-slate-800 dark:text-slate-100">
                                          {item.title}
                                        </h4>
                                        {isToday && (
                                          <span className="px-2 py-0.5 bg-blue-600 text-white text-xs font-medium rounded-full">
                                            Today
                                          </span>
                                        )}
                                        {!isPast && !isToday && daysUntil <= 7 && (
                                          <span className="px-2 py-0.5 bg-orange-500 text-white text-xs font-medium rounded-full">
                                            In {daysUntil} {daysUntil === 1 ? 'day' : 'days'}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-4 mt-1 text-sm text-slate-600 dark:text-slate-400">
                                        <span className="flex items-center gap-1">
                                          📅 {new Date(item.date).toLocaleDateString('en-US', { 
                                            weekday: 'short',
                                            month: 'short', 
                                            day: 'numeric',
                                            year: 'numeric'
                                          })}
                                        </span>
                                        <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-700 rounded text-xs">
                                          {item.type}
                                        </span>
                                        {item.symbol && (
                                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                            {item.symbol}
                                          </span>
                                        )}
                                      </div>
                                      {item.remarks && (
                                        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                                          {item.remarks}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                
                                {/* Actions */}
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => {
                                      setEditingCalendarItem(item);
                                      setNewCalendarItem({ ...item });
                                      setShowCalendarForm(true);
                                    }}
                                    className="px-3 py-1 text-sm bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded hover:bg-blue-200 dark:hover:bg-blue-900/50 transition-colors"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    onClick={() => {
                                      if (confirm(`Delete calendar item "${item.title}"?`)) {
                                        setCalendarItems(calendarItems.filter(i => i.id !== item.id));
                                        console.log('🗑️ Deleted calendar item:', item.title);
                                      }
                                    }}
                                    className="px-3 py-1 text-sm bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded hover:bg-red-200 dark:hover:bg-red-900/50 transition-colors"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>
            )}

            {/* Calendar Grid View (Month) */}
            {calendarView === 'grid' && (
              <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700">
                {/* Month Navigation */}
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <button
                    onClick={() => {
                      const prevMonth = new Date(currentViewMonth);
                      prevMonth.setMonth(prevMonth.getMonth() - 1);
                      setCurrentViewMonth(prevMonth);
                    }}
                    className="px-3 py-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    ← Previous
                  </button>
                  <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
                    {currentViewMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                  </h3>
                  <button
                    onClick={() => {
                      const nextMonth = new Date(currentViewMonth);
                      nextMonth.setMonth(nextMonth.getMonth() + 1);
                      setCurrentViewMonth(nextMonth);
                    }}
                    className="px-3 py-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    Next →
                  </button>
                </div>

                {/* Calendar Grid */}
                <div className="p-6">
                  {(() => {
                    // Calendar grid logic
                    const year = currentViewMonth.getFullYear();
                    const month = currentViewMonth.getMonth();
                    
                    // Get first day of month and number of days
                    const firstDay = new Date(year, month, 1);
                    const lastDay = new Date(year, month + 1, 0);
                    const daysInMonth = lastDay.getDate();
                    const startingDayOfWeek = firstDay.getDay(); // 0 = Sunday
                    
                    // Get today for highlighting
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);
                    
                    // Build calendar cells
                    const cells = [];
                    
                    // Add empty cells for days before month starts
                    for (let i = 0; i < startingDayOfWeek; i++) {
                      cells.push(<div key={`empty-${i}`} className="aspect-square"></div>);
                    }
                    
                    // Add cells for each day of month
                    for (let day = 1; day <= daysInMonth; day++) {
                      const cellDate = new Date(year, month, day);
                      cellDate.setHours(0, 0, 0, 0);
                      // Build date string from local components (avoid timezone shift from toISOString)
                      const dateString = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                      const isToday = cellDate.getTime() === today.getTime();
                      const isPast = cellDate < today;
                      
                      // Find events for this day
                      const dayEvents = calendarItems.filter(item => item.date === dateString);
                      
                      cells.push(
                        <div
                          key={day}
                          className={`aspect-square border border-slate-200 dark:border-slate-700 rounded-lg p-2 transition-all ${
                            isToday 
                              ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-400 dark:border-blue-600 shadow-md' 
                              : isPast
                                ? 'bg-slate-50 dark:bg-slate-800/50'
                                : 'bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/50'
                          }`}
                        >
                          <div className={`text-sm font-semibold mb-1 ${
                            isToday 
                              ? 'text-blue-600 dark:text-blue-400' 
                              : isPast
                                ? 'text-slate-400 dark:text-slate-600'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}>
                            {day}
                          </div>
                          <div className="space-y-1 overflow-y-auto" style={{ maxHeight: '80px' }}>
                            {dayEvents.map(event => {
                              const typeEmoji = event.type === 'Dividend' ? '💰' :
                                               event.type === 'Earning report' ? '📊' :
                                               event.type === 'Event' ? '📅' : '📝';
                              return (
                                <div
                                  key={event.id}
                                  className="text-xs px-1.5 py-0.5 rounded truncate cursor-pointer transition-colors bg-gradient-to-r from-green-500 to-teal-600 text-white hover:from-green-600 hover:to-teal-700"
                                  title={`${typeEmoji} ${event.title}${event.symbol ? ` (${event.symbol})` : ''}`}
                                  onClick={() => {
                                    setEditingCalendarItem(event);
                                    setNewCalendarItem({ ...event });
                                    setShowCalendarForm(true);
                                  }}
                                >
                                  {typeEmoji} {event.title.length > 12 ? event.title.substring(0, 12) + '...' : event.title}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }
                    
                    return (
                      <div className="grid grid-cols-7 gap-2">
                        {/* Day headers */}
                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                          <div key={day} className="text-center font-semibold text-sm text-slate-600 dark:text-slate-400 pb-2">
                            {day}
                          </div>
                        ))}
                        {/* Calendar cells */}
                        {cells}
                      </div>
                    );
                  })()}
                </div>
                
                {/* Legend */}
                <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-700 flex items-center gap-6 text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded bg-blue-50 dark:bg-blue-900/20 border-2 border-blue-400"></div>
                    <span className="text-slate-600 dark:text-slate-400">Today</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded bg-gradient-to-r from-green-500 to-teal-600"></div>
                    <span className="text-slate-600 dark:text-slate-400">Has Events</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded bg-slate-50 dark:bg-slate-800/50"></div>
                    <span className="text-slate-600 dark:text-slate-400">Past</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'tracker' && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Value Tracker</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Record portfolio value snapshots over time</p>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowAddSnapshot(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
                >
                  ➕ Add Manual Snapshot
                </button>
                <button
                  onClick={addCurrentSnapshot}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                  📸 Snapshot Current Value
                </button>
              </div>
            </div>

            {/* Current Value Card */}
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <span className="text-blue-600 dark:text-blue-400 text-xl">💰</span>
                <div className="flex-1">
                  <div className="text-sm font-medium text-blue-800 dark:text-blue-200 mb-2">
                    <strong>Current Portfolio Value</strong>
                  </div>
                  <div className="text-3xl font-bold text-blue-600 dark:text-blue-400">
                    {metrics.totalValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <span className={`text-sm font-semibold ${metrics.change24hPercent >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {metrics.change24hPercent >= 0 ? '▲' : '▼'} {Math.abs(metrics.change24hPercent).toFixed(2)}% (24h)
                    </span>
                    <span className={`text-xs ${metrics.change24h >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {metrics.change24h >= 0 ? '+' : ''}{metrics.change24h.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                    </span>
                  </div>
                  <div className="text-xs text-blue-700 dark:text-blue-300 mt-2">
                    As of {new Date().toLocaleDateString('pl-PL')} • {ratesLine}
                  </div>
                </div>
              </div>
            </div>

            {/* Advanced Analytics Collapsible Panel */}
            {displaySnapshots.length >= 2 && (
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700">
                <button
                  onClick={() => setShowAnalytics(!showAnalytics)}
                  className="w-full px-6 py-4 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors rounded-xl"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{showAnalytics ? '📊' : '📈'}</span>
                    <div className="text-left">
                      <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
                        Advanced Analytics
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        CAGR, Risk Metrics, Volatility & Milestones
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-slate-600 dark:text-slate-400">
                      {showAnalytics ? 'Hide' : 'Show'}
                    </span>
                    <svg 
                      className={`w-5 h-5 text-slate-600 dark:text-slate-400 transition-transform ${showAnalytics ? 'rotate-180' : ''}`}
                      fill="none" 
                      stroke="currentColor" 
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>
                
                {showAnalytics && (
                  <div className="px-6 pb-6 space-y-4">
                    {/* CAGR Card */}
                    {(() => {
                      if (displaySnapshots.length < 2) return null;
              
              // Get oldest and newest snapshots
              const sortedSnapshots = [...valueSnapshots].sort((a, b) => new Date(a.date) - new Date(b.date));
              const oldestSnapshot = sortedSnapshots[0];
              const newestSnapshot = sortedSnapshots[sortedSnapshots.length - 1];
              
              const startDate = new Date(oldestSnapshot.date);
              const endDate = new Date(newestSnapshot.date);
              const startValue = oldestSnapshot.value;
              const endValue = newestSnapshot.value;
              
              // Calculate time period in years (including partial years)
              const timeDiffMs = endDate - startDate;
              const timeDiffDays = timeDiffMs / (1000 * 60 * 60 * 24);
              const timeDiffYears = timeDiffDays / 365.25;
              
              // Only show CAGR if time period is meaningful (at least 30 days)
              if (timeDiffDays < 30) return null;
              
              // Calculate CAGR: (Ending Value / Beginning Value)^(1 / Years) - 1
              const cagr = Math.pow(endValue / startValue, 1 / timeDiffYears) - 1;
              const cagrPercent = cagr * 100;
              
              // Calculate total return
              const totalReturn = ((endValue - startValue) / startValue) * 100;
              
              return (
                <div className="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <span className="text-green-600 dark:text-green-400 text-xl">📈</span>
                    <div className="flex-1">
                      <div className="text-sm font-medium text-green-800 dark:text-green-200 mb-2">
                        <strong>Compound Annual Growth Rate (CAGR)</strong>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <div className="text-xs text-green-700 dark:text-green-300 mb-1">CAGR</div>
                          <div className={`text-2xl font-bold ${cagrPercent >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                            {cagrPercent >= 0 ? '+' : ''}{cagrPercent.toFixed(2)}%
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-green-700 dark:text-green-300 mb-1">Total Return</div>
                          <div className={`text-2xl font-bold ${totalReturn >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                            {totalReturn >= 0 ? '+' : ''}{totalReturn.toFixed(2)}%
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-green-700 dark:text-green-300 mb-1">Time Period</div>
                          <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                            {timeDiffYears.toFixed(1)} yrs
                          </div>
                        </div>
                      </div>
                      <div className="text-xs text-green-700 dark:text-green-300 mt-3 pt-3 border-t border-green-200 dark:border-green-800">
                        <strong>Period:</strong> {startDate.toLocaleDateString('pl-PL')} ({startValue.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} PLN) → {endDate.toLocaleDateString('pl-PL')} ({endValue.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} PLN)
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

                    {/* Risk & Volatility Metrics */}
                    {(() => {
                      if (displaySnapshots.length < 2) return null;
              
              const sortedSnapshots = [...valueSnapshots].sort((a, b) => new Date(a.date) - new Date(b.date));
              
              // Calculate Maximum Drawdown
              let maxDrawdown = 0;
              let maxDrawdownPeak = null;
              let maxDrawdownTrough = null;
              let currentPeak = sortedSnapshots[0];
              
              for (let i = 1; i < sortedSnapshots.length; i++) {
                const snapshot = sortedSnapshots[i];
                
                // Update peak if current value is higher
                if (snapshot.value > currentPeak.value) {
                  currentPeak = snapshot;
                }
                
                // Calculate drawdown from current peak
                const drawdown = ((snapshot.value - currentPeak.value) / currentPeak.value) * 100;
                
                if (drawdown < maxDrawdown) {
                  maxDrawdown = drawdown;
                  maxDrawdownPeak = currentPeak;
                  maxDrawdownTrough = snapshot;
                }
              }
              
              // Calculate Current Drawdown (from all-time high)
              const allTimeHigh = sortedSnapshots.reduce((max, s) => s.value > max.value ? s : max, sortedSnapshots[0]);
              const currentValue = metrics.totalValue;
              const currentDrawdown = ((currentValue - allTimeHigh.value) / allTimeHigh.value) * 100;
              
              // Calculate Volatility (Standard Deviation of returns)
              let monthlyReturns = [];
              for (let i = 1; i < sortedSnapshots.length; i++) {
                const prevValue = sortedSnapshots[i - 1].value;
                const currValue = sortedSnapshots[i].value;
                const returnPct = ((currValue - prevValue) / prevValue) * 100;
                monthlyReturns.push(returnPct);
              }
              
              const avgReturn = monthlyReturns.reduce((sum, r) => sum + r, 0) / monthlyReturns.length;
              const variance = monthlyReturns.reduce((sum, r) => sum + Math.pow(r - avgReturn, 2), 0) / monthlyReturns.length;
              const volatility = Math.sqrt(variance);
              
              return (
                <div className="bg-gradient-to-br from-orange-50 to-amber-50 dark:from-orange-900/20 dark:to-amber-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <span className="text-orange-600 dark:text-orange-400 text-xl">⚠️</span>
                    <div className="flex-1">
                      <div className="text-sm font-medium text-orange-800 dark:text-orange-200 mb-3">
                        <strong>Risk & Volatility Metrics</strong>
                      </div>
                      
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {/* Maximum Drawdown */}
                        <div className="bg-slate-100/80 dark:bg-slate-800/50 rounded-lg p-3 border border-orange-100 dark:border-orange-900">
                          <div className="text-xs text-orange-700 dark:text-orange-300 mb-1">Maximum Drawdown</div>
                          <div className="text-2xl font-bold text-red-600 dark:text-red-400">
                            {maxDrawdown.toFixed(2)}%
                          </div>
                          {maxDrawdownPeak && maxDrawdownTrough && (
                            <div className="text-xs text-orange-600 dark:text-orange-400 mt-2">
                              <div>Peak: {maxDrawdownPeak.value.toLocaleString('pl-PL', { minimumFractionDigits: 0 })} PLN</div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">{new Date(maxDrawdownPeak.date).toLocaleDateString('pl-PL')}</div>
                              <div className="mt-1">Trough: {maxDrawdownTrough.value.toLocaleString('pl-PL', { minimumFractionDigits: 0 })} PLN</div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">{new Date(maxDrawdownTrough.date).toLocaleDateString('pl-PL')}</div>
                            </div>
                          )}
                        </div>
                        
                        {/* Current Drawdown */}
                        <div className="bg-slate-100/80 dark:bg-slate-800/50 rounded-lg p-3 border border-orange-100 dark:border-orange-900">
                          <div className="text-xs text-orange-700 dark:text-orange-300 mb-1">Current Drawdown</div>
                          <div className={`text-2xl font-bold ${currentDrawdown < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>
                            {currentDrawdown.toFixed(2)}%
                          </div>
                          <div className="text-xs text-orange-600 dark:text-orange-400 mt-2">
                            <div>From ATH: {allTimeHigh.value.toLocaleString('pl-PL', { minimumFractionDigits: 0 })} PLN</div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">{new Date(allTimeHigh.date).toLocaleDateString('pl-PL')}</div>
                            {currentDrawdown < 0 && (
                              <div className="mt-1 text-red-600 dark:text-red-400">
                                -{Math.abs((currentValue - allTimeHigh.value)).toLocaleString('pl-PL', { minimumFractionDigits: 0 })} PLN
                              </div>
                            )}
                          </div>
                        </div>
                        
                        {/* Volatility */}
                        <div className="bg-slate-100/80 dark:bg-slate-800/50 rounded-lg p-3 border border-orange-100 dark:border-orange-900">
                          <div className="text-xs text-orange-700 dark:text-orange-300 mb-1">Volatility (Std Dev)</div>
                          <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                            {volatility.toFixed(2)}%
                          </div>
                          <div className="text-xs text-orange-600 dark:text-orange-400 mt-2">
                            <div>Avg Return: {avgReturn >= 0 ? '+' : ''}{avgReturn.toFixed(2)}%</div>
                            <div className="mt-1">
                              {volatility < 5 ? '🟢 Low volatility' : 
                               volatility < 15 ? '🟡 Moderate volatility' : 
                               '🔴 High volatility'}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                              Based on {monthlyReturns.length} periods
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                      );
                    })()}

                    {/* Milestones & Achievements */}
                    {(() => {
                      if (displaySnapshots.length < 2) return null;
              
              const sortedSnapshots = [...valueSnapshots].sort((a, b) => new Date(a.date) - new Date(b.date));
              
              // All-Time High
              const allTimeHigh = sortedSnapshots.reduce((max, s) => s.value > max.value ? s : max, sortedSnapshots[0]);
              
              // Calculate period returns
              let periodReturns = [];
              for (let i = 1; i < sortedSnapshots.length; i++) {
                const prevSnapshot = sortedSnapshots[i - 1];
                const currSnapshot = sortedSnapshots[i];
                const returnPct = ((currSnapshot.value - prevSnapshot.value) / prevSnapshot.value) * 100;
                const returnAbs = currSnapshot.value - prevSnapshot.value;
                
                periodReturns.push({
                  startDate: prevSnapshot.date,
                  endDate: currSnapshot.date,
                  startValue: prevSnapshot.value,
                  endValue: currSnapshot.value,
                  returnPct: returnPct,
                  returnAbs: returnAbs
                });
              }
              
              // Best and Worst Periods
              const bestPeriod = periodReturns.reduce((max, p) => p.returnPct > max.returnPct ? p : max, periodReturns[0]);
              const worstPeriod = periodReturns.reduce((min, p) => p.returnPct < min.returnPct ? p : min, periodReturns[0]);
              
              return (
                <div className="bg-gradient-to-br from-purple-50 to-indigo-50 dark:from-purple-900/20 dark:to-indigo-900/20 border border-purple-200 dark:border-purple-800 rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <span className="text-purple-600 dark:text-purple-400 text-xl">🏆</span>
                    <div className="flex-1">
                      <div className="text-sm font-medium text-purple-800 dark:text-purple-200 mb-3">
                        <strong>Milestones & Achievements</strong>
                      </div>
                      
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {/* All-Time High */}
                        <div className="bg-slate-100/80 dark:bg-slate-800/50 rounded-lg p-3 border border-purple-100 dark:border-purple-900">
                          <div className="text-xs text-purple-700 dark:text-purple-300 mb-1">🏆 All-Time High</div>
                          <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">
                            {allTimeHigh.value.toLocaleString('pl-PL', { minimumFractionDigits: 0 })} PLN
                          </div>
                          <div className="text-xs text-purple-600 dark:text-purple-400 mt-2">
                            <div className="font-medium">{new Date(allTimeHigh.date).toLocaleDateString('pl-PL', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                              {(() => {
                                const daysSince = Math.floor((new Date() - new Date(allTimeHigh.date)) / (1000 * 60 * 60 * 24));
                                return daysSince === 0 ? 'Today!' : `${daysSince} days ago`;
                              })()}
                            </div>
                          </div>
                        </div>
                        
                        {/* Best Period */}
                        <div className="bg-slate-100/80 dark:bg-slate-800/50 rounded-lg p-3 border border-purple-100 dark:border-purple-900">
                          <div className="text-xs text-purple-700 dark:text-purple-300 mb-1">📈 Best Period</div>
                          <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                            +{bestPeriod.returnPct.toFixed(2)}%
                          </div>
                          <div className="text-xs text-purple-600 dark:text-purple-400 mt-2">
                            <div className="text-green-600 dark:text-green-400 font-medium">
                              +{bestPeriod.returnAbs.toLocaleString('pl-PL', { minimumFractionDigits: 0 })} PLN
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                              {new Date(bestPeriod.startDate).toLocaleDateString('pl-PL', { month: 'short', year: 'numeric' })} → {new Date(bestPeriod.endDate).toLocaleDateString('pl-PL', { month: 'short', year: 'numeric' })}
                            </div>
                          </div>
                        </div>
                        
                        {/* Worst Period */}
                        <div className="bg-slate-100/80 dark:bg-slate-800/50 rounded-lg p-3 border border-purple-100 dark:border-purple-900">
                          <div className="text-xs text-purple-700 dark:text-purple-300 mb-1">📉 Worst Period</div>
                          <div className="text-2xl font-bold text-red-600 dark:text-red-400">
                            {worstPeriod.returnPct.toFixed(2)}%
                          </div>
                          <div className="text-xs text-purple-600 dark:text-purple-400 mt-2">
                            <div className="text-red-600 dark:text-red-400 font-medium">
                              {worstPeriod.returnAbs.toLocaleString('pl-PL', { minimumFractionDigits: 0 })} PLN
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                              {new Date(worstPeriod.startDate).toLocaleDateString('pl-PL', { month: 'short', year: 'numeric' })} → {new Date(worstPeriod.endDate).toLocaleDateString('pl-PL', { month: 'short', year: 'numeric' })}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}

            {/* Add Manual Snapshot Form */}
            {showAddSnapshot && (
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <h3 className="text-lg font-semibold mb-4">Add Manual Snapshot</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Date *</label>
                    <input
                      type="date"
                      value={newSnapshot.date}
                      onChange={(e) => setNewSnapshot({ ...newSnapshot, date: e.target.value })}
                      className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Value (PLN) *</label>
                    <input
                      type="number"
                      placeholder="0.00"
                      value={newSnapshot.value}
                      onChange={(e) => setNewSnapshot({ ...newSnapshot, value: e.target.value })}
                      className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                </div>
                <div className="flex gap-3 mt-4">
                  <button
                    onClick={addManualSnapshot}
                    className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                  >
                    Add Snapshot
                  </button>
                  <button
                    onClick={() => {
                      setShowAddSnapshot(false);
                      setNewSnapshot({ date: '', value: '' });
                    }}
                    className="px-6 py-2 bg-slate-200 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-300 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Value History Chart */}
            {valueSnapshots.length > 0 && (
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Value History Chart</h3>
                <div className="w-full" style={{ height: '400px' }}>
                  <canvas ref={snapshotChartRef}></canvas>
                </div>
              </div>
            )}

            {/* Y/Y Gain Summary */}
            {(() => {
              // Group snapshots by year
              const snapshotsByYear = {};
              displaySnapshots.forEach(snapshot => {
                const year = new Date(snapshot.date).getFullYear();
                if (!snapshotsByYear[year]) {
                  snapshotsByYear[year] = [];
                }
                snapshotsByYear[year].push(snapshot);
              });

              // Get sorted years
              const years = Object.keys(snapshotsByYear).map(Number).sort((a, b) => a - b);
              
              // Calculate Y/Y gains (skip the first/oldest year)
              const yoyData = [];
              for (let i = 1; i < years.length; i++) {
                const currentYear = years[i];
                const previousYear = years[i - 1];
                
                // Get newest (latest) snapshot from current year
                const currentYearSnapshots = snapshotsByYear[currentYear].sort((a, b) => new Date(b.date) - new Date(a.date));
                const endValue = currentYearSnapshots[0].value;
                
                // Get newest (latest) snapshot from previous year
                const previousYearSnapshots = snapshotsByYear[previousYear].sort((a, b) => new Date(b.date) - new Date(a.date));
                const startValue = previousYearSnapshots[0].value;
                
                const gainAmount = endValue - startValue;
                const gainPercent = (gainAmount / startValue) * 100;
                
                yoyData.push({
                  year: currentYear,
                  start: startValue,
                  end: endValue,
                  gainAmount: gainAmount,
                  gainPercent: gainPercent
                });
              }

              if (yoyData.length === 0) return null;

              return (
                <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                  {/* Y/Y Gain Chart - Takes 3 columns */}
                  <div className="lg:col-span-3 bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                    <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Y/Y Gain Chart</h3>
                    <div className="w-full" style={{ height: '400px' }}>
                      <canvas ref={yoyChartRef}></canvas>
                    </div>
                  </div>

                  {/* Y/Y Gain Table - Takes 2 columns */}
                  <div className="lg:col-span-2 bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                    <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Y/Y Gain</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead className="bg-slate-100 dark:bg-slate-700 border-b border-slate-200">
                          <tr>
                            <th className="px-4 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Year</th>
                            <th className="px-4 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Gain</th>
                            <th className="px-4 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">%</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {yoyData.map(row => (
                            <tr key={row.year} className="hover:bg-slate-100 dark:bg-slate-700">
                              <td className="px-4 py-3 text-sm font-semibold text-slate-900 dark:text-slate-50">
                                {row.year}
                              </td>
                              <td className="px-4 py-3 text-sm text-right">
                                <span className={`font-medium ${row.gainAmount >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                  {row.gainAmount >= 0 ? '+' : ''}{row.gainAmount.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} PLN
                                </span>
                              </td>
                              <td className="px-4 py-3 text-sm text-right">
                                <span className={`font-semibold ${row.gainPercent >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                  {row.gainPercent >= 0 ? '+' : ''}{row.gainPercent.toFixed(1)}%
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Snapshots Table - Collapsible */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
              {/* Header Button */}
              <button
                onClick={() => setShowValueHistory(!showValueHistory)}
                className="w-full px-6 py-4 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                <div className="text-left">
                  <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    📊 Value History
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    All recorded portfolio value snapshots
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-slate-600 dark:text-slate-400">
                    {showValueHistory ? 'Hide' : 'Show'}
                  </span>
                  <svg 
                    className={`w-5 h-5 text-slate-600 dark:text-slate-400 transition-transform ${showValueHistory ? 'rotate-180' : ''}`}
                    fill="none" 
                    stroke="currentColor" 
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </button>

              {/* Collapsible Content */}
              {showValueHistory && (
                <div className="px-6 pb-6">
                  {valueSnapshots.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead className="bg-slate-100 dark:bg-slate-700 border-b border-slate-200">
                          <tr>
                            <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Date</th>
                            <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Value (PLN)</th>
                            <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Change</th>
                            <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {displaySnapshots.map((snapshot, index) => {
                        const previousSnapshot = displaySnapshots[index + 1];
                        const change = previousSnapshot ? snapshot.value - previousSnapshot.value : 0;
                        const changePercent = previousSnapshot ? ((snapshot.value - previousSnapshot.value) / previousSnapshot.value) * 100 : 0;
                        const isEditing = editingSnapshot === snapshot.id;
                        
                        return (
                          <tr key={snapshot.id} className="hover:bg-slate-100 dark:bg-slate-700">
                            {isEditing ? (
                              <>
                                <td className="px-6 py-4">
                                  <input
                                    type="date"
                                    value={newSnapshot.date}
                                    onChange={(e) => setNewSnapshot({ ...newSnapshot, date: e.target.value })}
                                    className="w-full px-2 py-1 text-sm bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                  />
                                </td>
                                <td className="px-6 py-4">
                                  <input
                                    type="number"
                                    value={newSnapshot.value}
                                    onChange={(e) => setNewSnapshot({ ...newSnapshot, value: e.target.value })}
                                    className="w-full px-2 py-1 text-sm bg-slate-50 dark:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded text-right focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                  />
                                </td>
                                <td className="px-6 py-4 text-sm text-slate-400 text-right">-</td>
                                <td className="px-6 py-4 text-sm text-right">
                                  <div className="flex gap-2 justify-end">
                                    <button
                                      onClick={updateSnapshot}
                                      className="text-green-600 hover:text-green-800 font-medium"
                                    >
                                      Save
                                    </button>
                                    <button
                                      onClick={cancelEditSnapshot}
                                      className="text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:text-slate-100 font-medium"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-6 py-4 text-sm text-slate-900 dark:text-slate-50">
                                  {new Date(snapshot.date).toLocaleDateString('pl-PL', { 
                                    year: 'numeric', 
                                    month: 'long', 
                                    day: 'numeric' 
                                  })}
                                </td>
                                <td className="px-6 py-4 text-sm font-semibold text-slate-900 dark:text-slate-50 text-right">
                                  {snapshot.value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                                </td>
                                <td className="px-6 py-4 text-sm text-right">
                                  {previousSnapshot ? (
                                    <div className={`font-medium ${change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                      {change >= 0 ? '+' : ''}{change.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                                      <div className="text-xs">
                                        ({changePercent >= 0 ? '+' : ''}{changePercent.toFixed(2)}%)
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-400">-</span>
                                  )}
                                </td>
                                <td className="px-6 py-4 text-sm text-right">
                                  <div className="flex gap-2 justify-end">
                                    <button
                                      onClick={() => startEditSnapshot(snapshot)}
                                      className="text-blue-600 hover:text-blue-800 font-medium"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      onClick={() => deleteSnapshot(snapshot.id)}
                                      className="text-red-600 hover:text-red-800 font-medium"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-12">
                  <div className="text-slate-400 text-lg mb-2">📊</div>
                  <p className="text-slate-600 dark:text-slate-400 mb-4">No value snapshots recorded yet</p>
                  <button
                    onClick={addCurrentSnapshot}
                    className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                  >
                    Record First Snapshot
                  </button>
                </div>
              )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* My Accounts Tab */}
        {activeTab === 'accounts' && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">My Accounts</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Manage your brokerage and bank accounts</p>
              </div>
              <button
                onClick={() => setShowAddAccount(true)}
                className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              >
                ➕ Add Account
              </button>
            </div>

            {/* Add Account Form */}
            {showAddAccount && (
              <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-6 border border-slate-200 dark:border-slate-700">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Add New Account</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Account Name *
                    </label>
                    <input
                      type="text"
                      value={newAccount.name}
                      onChange={(e) => setNewAccount({...newAccount, name: e.target.value})}
                      placeholder="e.g., XTB Brokerage"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Account Number *
                    </label>
                    <input
                      type="text"
                      value={newAccount.accountNumber}
                      onChange={(e) => {
                        const formatted = formatAccountNumber(e.target.value);
                        setNewAccount({...newAccount, accountNumber: formatted});
                      }}
                      placeholder="XX XXXX XXXX XXXX XXXX XXXX XXXX"
                      maxLength="32"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:text-slate-100 font-mono tracking-wide"
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">26 digits formatted automatically</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Link (Optional)
                    </label>
                    <input
                      type="url"
                      value={newAccount.link}
                      onChange={(e) => setNewAccount({...newAccount, link: e.target.value})}
                      placeholder="https://..."
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div className="flex gap-3 mt-4">
                  <button
                    onClick={addAccount}
                    className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors font-medium"
                  >
                    Save Account
                  </button>
                  <button
                    onClick={() => {
                      setShowAddAccount(false);
                      setNewAccount({ name: '', accountNumber: '', link: '' });
                    }}
                    className="px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors font-medium"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Accounts List */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-100 dark:bg-slate-700 border-b border-slate-200 dark:border-slate-600">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Account Name</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Account Number</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Link</th>
                      <th className="px-6 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {displayAccounts.length === 0 ? (
                      <tr>
                        <td colSpan="4" className="px-6 py-8 text-center text-slate-500 dark:text-slate-400">
                          No accounts added yet. Click "Add Account" to get started.
                        </td>
                      </tr>
                    ) : (
                      displayAccounts.map(account => (
                        <tr key={account.id} className="hover:bg-slate-100 dark:hover:bg-slate-700">
                          {editingAccount === account.id ? (
                            <>
                              {/* Edit Mode */}
                              <td className="px-6 py-4">
                                <input
                                  type="text"
                                  value={newAccount.name}
                                  onChange={(e) => setNewAccount({...newAccount, name: e.target.value})}
                                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-600 dark:text-slate-100 text-sm"
                                />
                              </td>
                              <td className="px-6 py-4">
                                <input
                                  type="text"
                                  value={newAccount.accountNumber}
                                  onChange={(e) => {
                                    const formatted = formatAccountNumber(e.target.value);
                                    setNewAccount({...newAccount, accountNumber: formatted});
                                  }}
                                  placeholder="XX XXXX XXXX XXXX XXXX XXXX XXXX"
                                  maxLength="32"
                                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-600 dark:text-slate-100 text-sm font-mono tracking-wide"
                                />
                              </td>
                              <td className="px-6 py-4">
                                <input
                                  type="url"
                                  value={newAccount.link}
                                  onChange={(e) => setNewAccount({...newAccount, link: e.target.value})}
                                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-600 dark:text-slate-100 text-sm"
                                />
                              </td>
                              <td className="px-6 py-4 text-right">
                                <div className="flex justify-end gap-2">
                                  <button
                                    onClick={saveAccountEdit}
                                    className="px-3 py-1.5 bg-green-600 text-white rounded hover:bg-green-700 transition-colors text-sm font-medium"
                                  >
                                    Save
                                  </button>
                                  <button
                                    onClick={cancelAccountEdit}
                                    className="px-3 py-1.5 bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-300 rounded hover:bg-slate-300 dark:hover:bg-slate-500 transition-colors text-sm font-medium"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </td>
                            </>
                          ) : (
                            <>
                              {/* View Mode */}
                              <td className="px-6 py-4 text-sm font-medium text-slate-900 dark:text-slate-50">
                                {account.name}
                              </td>
                              <td className="px-6 py-4 text-sm text-slate-700 dark:text-slate-300 font-mono tracking-wide">
                                {formatAccountNumber(account.accountNumber)}
                              </td>
                              <td className="px-6 py-4 text-sm text-slate-700 dark:text-slate-300">
                                {account.link ? (
                                  <a
                                    href={account.link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                                  >
                                    🔗 Open Link
                                  </a>
                                ) : (
                                  <span className="text-slate-400 dark:text-slate-500">No link</span>
                                )}
                              </td>
                              <td className="px-6 py-4 text-right">
                                <div className="flex justify-end gap-2">
                                  <button
                                    onClick={() => startEditAccount(account)}
                                    className="px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors text-sm font-medium"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    onClick={() => deleteAccount(account.id)}
                                    className="px-3 py-1.5 bg-red-600 text-white rounded hover:bg-red-700 transition-colors text-sm font-medium"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </td>
                            </>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Info Box */}
            {accounts.length > 0 && (
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                <div className="flex gap-3">
                  <div className="text-2xl">ℹ️</div>
                  <div>
                    <h4 className="font-semibold text-blue-900 dark:text-blue-100 mb-1">Account Management</h4>
                    <p className="text-sm text-blue-800 dark:text-blue-200">
                      Store account numbers and links to quickly access your brokerage and bank accounts. All data is stored locally in your browser.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Settings Tab */}
        {activeTab === 'settings' && (
          <div className="space-y-4 md:space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-slate-100">Settings</h2>
                <p className="text-xs md:text-sm text-slate-600 dark:text-slate-400 mt-1">Configure your API keys and application settings</p>
              </div>
            </div>

            {/* API Keys Section */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-4 md:p-6 border border-slate-200 dark:border-slate-700">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-4 md:mb-6">
                <div className="flex-1">
                  <h3 className="text-base md:text-lg font-semibold text-slate-800 dark:text-slate-100">API Keys</h3>
                  <p className="text-xs md:text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Store your API keys securely. They're saved in localStorage and synced to your cloud account.
                  </p>
                  {apiKeysLastSynced && (
                    <p className="text-xs text-green-600 dark:text-green-400 mt-1">
                      ✓ Last synced: {apiKeysLastSynced.toLocaleString()}
                    </p>
                  )}
                </div>
                <button
                  onClick={async () => {
                    await syncApiKeys();
                    alert('API keys synced with cloud!');
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={!user}
                  title={user ? 'Sync API keys with cloud' : 'Login required to sync'}
                >
                  🔄 Sync with Cloud
                </button>
              </div>

              {/* Info Banner */}
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3 md:p-4 mb-4 md:mb-6">
                <div className="flex items-start gap-2 md:gap-3">
                  <span className="text-blue-600 dark:text-blue-400 text-lg md:text-xl flex-shrink-0">ℹ️</span>
                  <div className="text-xs md:text-sm text-blue-800 dark:text-blue-200 flex-1">
                    <strong>Security Note:</strong> Your API keys are stored locally in your browser and optionally synced to your Supabase account (encrypted with RLS). 
                    They are never sent to any third parties except the respective API providers when making requests.
                    {!user && (
                      <div className="mt-2 text-yellow-700 dark:text-yellow-300">
                        ⚠️ <strong>You are not logged in.</strong> API keys will only be saved locally. Sign in to sync across devices.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* API Key Forms */}
              <div className="space-y-4 md:space-y-6">
                {/* Finnhub */}
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 md:p-4">
                  <div className="flex items-start gap-2 md:gap-3 mb-3">
                    <span className="text-xl md:text-2xl flex-shrink-0">📈</span>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm md:text-base font-semibold text-slate-900 dark:text-slate-100">Finnhub API</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 break-words">
                        Stock prices, market news, and company news • <a href="https://finnhub.io" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">Get free API key</a>
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs md:text-sm font-medium text-slate-700 dark:text-slate-300">
                      API Key
                    </label>
                    <input
                      type="text"
                      value={apiKeys.finnhub}
                      onChange={(e) => {
                        const newKeys = { ...apiKeys, finnhub: e.target.value };
                        saveApiKeys(newKeys);
                      }}
                      placeholder="Enter your Finnhub API key"
                      className="w-full px-3 md:px-4 py-2 md:py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:text-slate-100 text-xs md:text-sm font-mono"
                    />
                    {apiKeys.finnhub && (
                      <p className="text-xs text-green-600 dark:text-green-400">✓ API key configured</p>
                    )}
                  </div>
                </div>

                {/* Alpha Vantage */}
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 md:p-4">
                  <div className="flex items-start gap-2 md:gap-3 mb-3">
                    <span className="text-xl md:text-2xl flex-shrink-0">💰</span>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm md:text-base font-semibold text-slate-900 dark:text-slate-100">Alpha Vantage API</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 break-words">
                        Dividend data and upcoming dividend dates • <a href="https://www.alphavantage.co/support/#api-key" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">Get free API key</a>
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs md:text-sm font-medium text-slate-700 dark:text-slate-300">
                      API Key
                    </label>
                    <input
                      type="text"
                      value={apiKeys.alphaVantage}
                      onChange={(e) => {
                        const newKeys = { ...apiKeys, alphaVantage: e.target.value };
                        saveApiKeys(newKeys);
                      }}
                      placeholder="Enter your Alpha Vantage API key"
                      className="w-full px-3 md:px-4 py-2 md:py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:text-slate-100 text-xs md:text-sm font-mono"
                    />
                    {apiKeys.alphaVantage && (
                      <p className="text-xs text-green-600 dark:text-green-400">✓ API key configured</p>
                    )}
                  </div>
                </div>

                {/* Gemini */}
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 md:p-4">
                  <div className="flex items-start gap-2 md:gap-3 mb-3">
                    <span className="text-xl md:text-2xl flex-shrink-0">🤖</span>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm md:text-base font-semibold text-slate-900 dark:text-slate-100">Google Gemini API</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 break-words">
                        AI portfolio analysis and chat assistant • <a href="https://makersuite.google.com/app/apikey" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">Get free API key</a>
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs md:text-sm font-medium text-slate-700 dark:text-slate-300">
                      API Key
                    </label>
                    <input
                      type="text"
                      value={apiKeys.gemini}
                      onChange={(e) => {
                        const newKeys = { ...apiKeys, gemini: e.target.value };
                        saveApiKeys(newKeys);
                      }}
                      placeholder="Enter your Gemini API key"
                      className="w-full px-3 md:px-4 py-2 md:py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:text-slate-100 text-xs md:text-sm font-mono"
                    />
                    {apiKeys.gemini && (
                      <p className="text-xs text-green-600 dark:text-green-400">✓ API key configured</p>
                    )}
                  </div>
                </div>

                {/* Groq */}
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 md:p-4">
                  <div className="flex items-start gap-2 md:gap-3 mb-3">
                    <span className="text-xl md:text-2xl flex-shrink-0">⚡</span>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm md:text-base font-semibold text-slate-900 dark:text-slate-100">Groq API</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 break-words">
                        AI report generation (optional) • <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">Get free API key</a>
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs md:text-sm font-medium text-slate-700 dark:text-slate-300">
                      API Key
                    </label>
                    <input
                      type="text"
                      value={apiKeys.groq}
                      onChange={(e) => {
                        const newKeys = { ...apiKeys, groq: e.target.value };
                        saveApiKeys(newKeys);
                      }}
                      placeholder="Enter your Groq API key (optional)"
                      className="w-full px-3 md:px-4 py-2 md:py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:text-slate-100 text-xs md:text-sm font-mono"
                    />
                    {apiKeys.groq && (
                      <p className="text-xs text-green-600 dark:text-green-400">✓ API key configured</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-2 md:gap-3 mt-4 md:mt-6 pt-4 md:pt-6 border-t border-slate-200 dark:border-slate-700">
                <button
                  onClick={async () => {
                    const confirmClear = confirm('Are you sure you want to clear all API keys? This cannot be undone.');
                    if (confirmClear) {
                      const emptyKeys = {
                        finnhub: '',
                        alphaVantage: '',
                        gemini: '',
                        groq: ''
                      };
                      await saveApiKeys(emptyKeys);
                      alert('All API keys cleared!');
                    }
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm font-medium"
                >
                  🗑️ Clear All Keys
                </button>
                
                <button
                  onClick={() => {
                    const hasAnyKey = apiKeys.finnhub || apiKeys.alphaVantage || apiKeys.gemini || apiKeys.groq;
                    if (hasAnyKey) {
                      alert('API Keys Status:\n\n' +
                        `Finnhub: ${apiKeys.finnhub ? '✓ Configured' : '✗ Not set'}\n` +
                        `Alpha Vantage: ${apiKeys.alphaVantage ? '✓ Configured' : '✗ Not set'}\n` +
                        `Gemini: ${apiKeys.gemini ? '✓ Configured' : '✗ Not set'}\n` +
                        `Groq: ${apiKeys.groq ? '✓ Configured' : '✗ Not set (optional)'}`
                      );
                    } else {
                      alert('No API keys configured yet. Add your keys above to get started!');
                    }
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-slate-600 text-white rounded-lg hover:bg-slate-700 transition-colors text-sm font-medium"
                >
                  ℹ️ Check Status
                </button>
              </div>
            </div>

            {/* Backup & Export Section */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl shadow-sm p-4 md:p-6 border border-slate-200 dark:border-slate-700">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base md:text-lg font-semibold text-slate-800 dark:text-slate-100">💾 Backup &amp; Export</h3>
                  <p className="text-xs md:text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Download your data as files, and restore it if something goes wrong. API keys are never included in files.
                  </p>
                </div>
                <div className={`text-xs font-medium px-2.5 py-1 rounded-full self-start whitespace-nowrap ${
                  daysSinceBackup === null || daysSinceBackup > 30
                    ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300'
                    : 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
                }`}>
                  {lastBackupAt
                    ? `Last full backup: ${new Date(lastBackupAt).toLocaleDateString('pl-PL')} (${daysSinceBackup === 0 ? 'today' : daysSinceBackup === 1 ? '1 day ago' : `${daysSinceBackup} days ago`})`
                    : 'No full backup yet'}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Full backup + restore */}
                <div className="bg-white dark:bg-slate-700/50 rounded-lg p-3 md:p-4 border border-slate-200 dark:border-slate-600 space-y-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Full backup</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      One JSON file with positions, value history, watchlist, accounts, calendar and AI chat.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      onClick={() => exportData()}
                      className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium"
                    >
                      📥 Download full backup
                    </button>
                    <label className="flex-1 px-4 py-2 bg-slate-200 dark:bg-slate-600 text-slate-800 dark:text-slate-100 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-500 transition-colors text-sm font-medium text-center cursor-pointer">
                      📤 Restore from file…
                      <input type="file" accept=".json,application/json" onChange={importData} className="hidden" />
                    </label>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 grid grid-cols-3 gap-1">
                    <span>📊 {positions.length} positions</span>
                    <span>📈 {valueSnapshots.length} snapshots</span>
                    <span>👁️ {watchlist.length} watchlist</span>
                    <span>🏦 {accounts.length} accounts</span>
                    <span>📅 {calendarItems.length} calendar</span>
                    <span>💬 {chatMessages.length} chat</span>
                  </div>
                </div>

                {/* Spreadsheet exports */}
                <div className="bg-white dark:bg-slate-700/50 rounded-lg p-3 md:p-4 border border-slate-200 dark:border-slate-600 space-y-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Spreadsheet export (CSV)</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      For Excel or Google Sheets. Semicolon-separated with decimal commas, so it opens directly in Polish Excel. For viewing only: restore uses the full backup.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      onClick={exportPositionsCsv}
                      disabled={positions.length === 0}
                      className="px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      💼 Positions
                    </button>
                    <button
                      onClick={exportWatchlistCsv}
                      disabled={watchlist.length === 0}
                      className="px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      👁️ Watchlist
                    </button>
                    <button
                      onClick={exportSnapshotsCsv}
                      disabled={valueSnapshots.length === 0}
                      className="px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      📉 Value history
                    </button>
                  </div>
                </div>
              </div>

              {/* Automatic restore points */}
              <div className="mt-4 bg-white dark:bg-slate-700/50 rounded-lg p-3 md:p-4 border border-slate-200 dark:border-slate-600">
                <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">🛟 Automatic restore points</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-3">
                  The first time you open the app each day, a copy of your data is kept in this browser (last {MAX_RESTORE_POINTS} days, chat not included). They live only on this device: use full backups for anything you can't afford to lose.
                </p>
                {restorePoints.length === 0 ? (
                  <div className="text-xs text-slate-500 dark:text-slate-400 italic">No restore points yet.</div>
                ) : (
                  <div className="space-y-1">
                    {restorePoints.map(rp => {
                      const c = countBackupItems(rp.data);
                      return (
                        <div key={rp.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-800">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                              {new Date(rp.createdAt).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' })}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {c.positions ?? 0} positions · {c.snapshots ?? 0} snapshots · {c.watchlist ?? 0} watchlist · {c.accounts ?? 0} accounts
                            </div>
                          </div>
                          <div className="flex gap-2 flex-shrink-0">
                            <button
                              onClick={() => downloadRestorePoint(rp)}
                              className="px-2.5 py-1 text-xs rounded bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-500 transition-colors"
                            >
                              Download
                            </button>
                            <button
                              onClick={() => openRestorePoint(rp)}
                              className="px-2.5 py-1 text-xs rounded bg-amber-500 text-white hover:bg-amber-600 transition-colors"
                            >
                              Restore…
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Setup Guide */}
            <div className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 rounded-xl p-4 md:p-6 border border-blue-200 dark:border-blue-800">
              <h3 className="text-base md:text-lg font-semibold text-slate-900 dark:text-slate-100 mb-3 md:mb-4">🚀 Quick Setup Guide</h3>
              
              <div className="space-y-3 md:space-y-4">
                <div className="flex items-start gap-2 md:gap-3">
                  <span className="text-lg md:text-xl flex-shrink-0">1️⃣</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs md:text-sm font-medium text-slate-900 dark:text-slate-100">Get Your API Keys</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Click the links above to get free API keys from each provider. Most offer generous free tiers.
                    </p>
                  </div>
                </div>
                
                <div className="flex items-start gap-2 md:gap-3">
                  <span className="text-lg md:text-xl flex-shrink-0">2️⃣</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs md:text-sm font-medium text-slate-900 dark:text-slate-100">Enter Your Keys</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Paste each API key into the respective field above. They're automatically saved as you type.
                    </p>
                  </div>
                </div>
                
                <div className="flex items-start gap-2 md:gap-3">
                  <span className="text-lg md:text-xl flex-shrink-0">3️⃣</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs md:text-sm font-medium text-slate-900 dark:text-slate-100">Sync Across Devices (Optional)</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      {user 
                        ? 'Click "Sync with Cloud" to save your keys to your account and access them on any device.'
                        : 'Sign in to sync your API keys across devices.'
                      }
                    </p>
                  </div>
                </div>
                
                <div className="flex items-start gap-2 md:gap-3">
                  <span className="text-lg md:text-xl flex-shrink-0">4️⃣</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs md:text-sm font-medium text-slate-900 dark:text-slate-100">Start Using the App!</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Refresh prices, fetch dividends, chat with AI - everything will now work with your own API keys.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      
      {/* Restore Preview Modal */}
      {pendingRestore && (() => {
        const incoming = countBackupItems(pendingRestore.data);
        const current = countBackupItems({ positions, snapshots: valueSnapshots, watchlist, accounts, calendarItems, chatMessages });
        const rows = [
          ['📊 Positions', 'positions'],
          ['📈 Value snapshots', 'snapshots'],
          ['👁️ Watchlist', 'watchlist'],
          ['🏦 Accounts', 'accounts'],
          ['📅 Calendar', 'calendarItems'],
          ['💬 AI chat', 'chatMessages']
        ];
        return (
          <div
            className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[10000] backdrop-blur-sm"
            onClick={() => setPendingRestore(null)}
          >
            <div
              className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 dark:border-slate-700"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 bg-amber-50 dark:bg-amber-900/20">
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Restore backup?</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 break-all">
                  {pendingRestore.source}
                  {pendingRestore.exportDate && ` · saved ${new Date(pendingRestore.exportDate).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' })}`}
                </p>
              </div>

              <div className="px-5 py-4 space-y-4">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      <th className="text-left font-medium pb-1"></th>
                      <th className="text-right font-medium pb-1">Now</th>
                      <th className="text-right font-medium pb-1">After restore</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(([label, key]) => (
                      <tr key={key} className="border-t border-slate-100 dark:border-slate-700">
                        <td className="py-1 text-slate-700 dark:text-slate-300">{label}</td>
                        <td className="py-1 text-right tabular-nums text-slate-500 dark:text-slate-400">{current[key]}</td>
                        <td className="py-1 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {incoming[key] === null
                            ? <span className="font-normal text-xs text-slate-400 dark:text-slate-500">{current[key]} (kept)</span>
                            : incoming[key]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <p className="text-xs text-amber-700 dark:text-amber-300">
                  ⚠️ Your current data will be replaced by the contents of this backup. Sections marked "kept" aren't in the file and stay as they are.
                </p>

                <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restoreDownloadFirst}
                    onChange={(e) => setRestoreDownloadFirst(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>Download a backup of my current data first <span className="text-xs text-slate-500">(recommended)</span></span>
                </label>

                {user && (
                  <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={restoreToCloud}
                      onChange={(e) => setRestoreToCloud(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>Also replace my cloud data with this backup <span className="text-xs text-slate-500">(you'll be asked to confirm)</span></span>
                  </label>
                )}
              </div>

              <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-2">
                <button
                  onClick={() => setPendingRestore(null)}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={applyRestore}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-amber-600 text-white hover:bg-amber-700 transition-colors"
                >
                  Restore
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Global Asset Allocation Positions Modal */}
      {selectedAssetType && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50 backdrop-blur-sm"
          onClick={() => setSelectedAssetType(null)}
        >
          <div 
            className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-hidden border border-slate-200 dark:border-slate-700"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div 
              className="px-6 py-4 border-b border-slate-200 dark:border-slate-700"
              style={{ 
                background: `linear-gradient(135deg, ${COLORS[selectedAssetType]}15, ${COLORS[selectedAssetType]}05)`
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div 
                    className="w-8 h-8 rounded-full"
                    style={{ backgroundColor: COLORS[selectedAssetType] }}
                  ></div>
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                      {selectedAssetType} Positions
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      All your {selectedAssetType.toLowerCase()} holdings
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedAssetType(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Positions List */}
            <div className="p-6 overflow-y-auto max-h-[calc(80vh-120px)]">
              {(() => {
                const assetPositions = displayPositions.filter(pos => pos.type === selectedAssetType);

                if (assetPositions.length === 0) {
                  return (
                    <div className="text-center py-8 text-slate-500 dark:text-slate-400">
                      No {selectedAssetType.toLowerCase()} positions found
                    </div>
                  );
                }

                const totalAssetValue = assetPositions.reduce((sum, pos) => {
                  const valueNative = pos.quantity * pos.currentPrice;
                  return sum + toPLN(valueNative, pos);
                }, 0);

                return (
                  <div className="space-y-3">
                    {/* Summary Card */}
                    <div className="bg-slate-50 dark:bg-slate-900 rounded-lg p-4 border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm text-slate-600 dark:text-slate-400">Total {selectedAssetType} Value</div>
                          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                            {totalAssetValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm text-slate-600 dark:text-slate-400">Positions</div>
                          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                            {assetPositions.length}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Position Cards */}
                    {assetPositions.map(pos => {
                      const valueNative = pos.quantity * pos.currentPrice;
                      const isPLN = getCurrency(pos) === 'PLN';
                      const valuePLN = toPLN(valueNative, pos);
                      const percentOfAsset = (valuePLN / totalAssetValue * 100).toFixed(1);
                      const priceInfo = displayPriceData[pos.symbol];
                      const change24h = priceInfo?.change24h || 0;
                      const gain = (pos.currentPrice - pos.avgPrice) * pos.quantity;
                      const gainPercent = ((pos.currentPrice - pos.avgPrice) / pos.avgPrice) * 100;

                      return (
                        <div 
                          key={pos.id}
                          className="bg-white dark:bg-slate-700 rounded-lg p-4 border border-slate-200 dark:border-slate-600 hover:border-slate-300 dark:hover:border-slate-500 transition-colors"
                        >
                          <div className="flex items-start justify-between mb-3">
                            <div className="flex-grow">
                              <div className="flex items-center gap-2 mb-1">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                                  {pos.symbol || pos.name}
                                </h4>
                                {pos.tags && pos.tags.length > 0 && (
                                  <div className="flex gap-1 flex-wrap">
                                    {pos.tags.slice(0, 3).map(tag => (
                                      <span 
                                        key={tag}
                                        className="px-2 py-0.5 text-xs rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300"
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              {pos.symbol && pos.name && pos.symbol !== pos.name && (
                                <div className="text-sm text-slate-600 dark:text-slate-400">{pos.name}</div>
                              )}
                            </div>
                            <div className="text-right ml-4">
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {percentOfAsset}% of {selectedAssetType}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-3 text-sm">
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Quantity</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {pos.quantity.toLocaleString('pl-PL', { maximumFractionDigits: 4 })}
                              </div>
                            </div>
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Price</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {withCurrency(pos.currentPrice.toFixed(2), getCurrency(pos))}
                              </div>
                            </div>
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Avg Price</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {withCurrency(pos.avgPrice.toFixed(2), getCurrency(pos))}
                              </div>
                            </div>
                          </div>

                          {/* Gain/Loss */}
                          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-600 flex justify-between items-center">
                            <div>
                              <span className="text-xs text-slate-500 dark:text-slate-400">Total Gain/Loss: </span>
                              <span className={`font-semibold ${gain >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                {gain >= 0 ? '+' : ''}{withCurrency(gain.toFixed(2), getCurrency(pos))} ({gainPercent >= 0 ? '+' : ''}{gainPercent.toFixed(2)}%)
                              </span>
                            </div>
                            {change24h !== 0 && (
                              <div>
                                <span className="text-xs text-slate-500 dark:text-slate-400">24h: </span>
                                <span className={`text-sm font-medium ${change24h >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                  {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-700 flex justify-end">
              <button
                onClick={() => setSelectedAssetType(null)}
                className="px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg transition-colors font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IKE/IKZE Positions Modal */}
      {selectedIkeIkzeAssetType && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50 backdrop-blur-sm"
          onClick={() => setSelectedIkeIkzeAssetType(null)}
        >
          <div 
            className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-hidden border border-slate-200 dark:border-slate-700"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div 
              className="px-6 py-4 border-b border-slate-200 dark:border-slate-700"
              style={{ 
                background: `linear-gradient(135deg, ${COLORS[selectedIkeIkzeAssetType]}15, ${COLORS[selectedIkeIkzeAssetType]}05)`
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div 
                    className="w-8 h-8 rounded-full"
                    style={{ backgroundColor: COLORS[selectedIkeIkzeAssetType] }}
                  ></div>
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                      {selectedIkeIkzeAssetType} IKE/IKZE Positions
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      All your {selectedIkeIkzeAssetType.toLowerCase()} holdings with IKE or IKZE tag
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedIkeIkzeAssetType(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Positions List */}
            <div className="p-6 overflow-y-auto max-h-[calc(80vh-120px)]">
              {(() => {
                const ikeIkzePositions = displayPositions.filter(pos => 
                  pos.type === selectedIkeIkzeAssetType && 
                  pos.tags && 
                  (pos.tags.includes('IKE') || pos.tags.includes('IKZE'))
                );

                if (ikeIkzePositions.length === 0) {
                  return (
                    <div className="text-center py-8 text-slate-500 dark:text-slate-400">
                      No {selectedIkeIkzeAssetType.toLowerCase()} IKE/IKZE positions found
                    </div>
                  );
                }

                const totalIkeIkzeValue = ikeIkzePositions.reduce((sum, pos) => {
                  const valueNative = pos.quantity * pos.currentPrice;
                  return sum + toPLN(valueNative, pos);
                }, 0);

                return (
                  <div className="space-y-3">
                    {/* Summary Card */}
                    <div className="bg-slate-50 dark:bg-slate-900 rounded-lg p-4 border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm text-slate-600 dark:text-slate-400">Total {selectedIkeIkzeAssetType} IKE/IKZE Value</div>
                          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                            {totalIkeIkzeValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm text-slate-600 dark:text-slate-400">Positions</div>
                          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                            {ikeIkzePositions.length}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Position Cards */}
                    {ikeIkzePositions.map(pos => {
                      const valueNative = pos.quantity * pos.currentPrice;
                      const isPLN = getCurrency(pos) === 'PLN';
                      const valuePLN = toPLN(valueNative, pos);
                      const percentOfAsset = (valuePLN / totalIkeIkzeValue * 100).toFixed(1);
                      const priceInfo = displayPriceData[pos.symbol];
                      const change24h = priceInfo?.change24h || 0;
                      const gain = (pos.currentPrice - pos.avgPrice) * pos.quantity;
                      const gainPercent = ((pos.currentPrice - pos.avgPrice) / pos.avgPrice) * 100;

                      return (
                        <div 
                          key={pos.id}
                          className="bg-white dark:bg-slate-700 rounded-lg p-4 border border-slate-200 dark:border-slate-600 hover:border-slate-300 dark:hover:border-slate-500 transition-colors"
                        >
                          <div className="flex items-start justify-between mb-3">
                            <div className="flex-grow">
                              <div className="flex items-center gap-2 mb-1">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                                  {pos.symbol || pos.name}
                                </h4>
                                {pos.tags && pos.tags.length > 0 && (
                                  <div className="flex gap-1 flex-wrap">
                                    {pos.tags.slice(0, 3).map(tag => (
                                      <span 
                                        key={tag}
                                        className={`px-2 py-0.5 text-xs rounded-full ${
                                          tag === 'IKE' || tag === 'IKZE' 
                                            ? 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 font-semibold' 
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                        }`}
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              {pos.symbol && pos.name && pos.symbol !== pos.name && (
                                <div className="text-sm text-slate-600 dark:text-slate-400">{pos.name}</div>
                              )}
                            </div>
                            <div className="text-right ml-4">
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {percentOfAsset}% of IKE/IKZE {selectedIkeIkzeAssetType}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-3 text-sm">
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Quantity</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {pos.quantity.toLocaleString('pl-PL', { maximumFractionDigits: 4 })}
                              </div>
                            </div>
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Price</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {withCurrency(pos.currentPrice.toFixed(2), getCurrency(pos))}
                              </div>
                            </div>
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Avg Price</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {withCurrency(pos.avgPrice.toFixed(2), getCurrency(pos))}
                              </div>
                            </div>
                          </div>

                          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-600 flex items-center justify-between">
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Gain/Loss</div>
                              <div className={`font-semibold ${gain >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                {gain >= 0 ? '+' : ''}{toPLN(gain, pos).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-xs text-slate-500 dark:text-slate-400">Return</div>
                              <div className={`font-semibold ${gainPercent >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                {gainPercent >= 0 ? '+' : ''}{gainPercent.toFixed(2)}%
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-700 flex justify-end">
              <button
                onClick={() => setSelectedIkeIkzeAssetType(null)}
                className="px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg transition-colors font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Precious Metals Positions Modal */}
      {selectedMetalType && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50 backdrop-blur-sm"
          onClick={() => setSelectedMetalType(null)}
        >
          <div 
            className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-hidden border border-slate-200 dark:border-slate-700"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div 
              className="px-6 py-4 border-b border-slate-200 dark:border-slate-700"
              style={{ 
                background: `linear-gradient(135deg, ${PRECIOUS_METALS_COLORS[selectedMetalType]}15, ${PRECIOUS_METALS_COLORS[selectedMetalType]}05)`
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div 
                    className="w-8 h-8 rounded-full"
                    style={{ backgroundColor: PRECIOUS_METALS_COLORS[selectedMetalType] }}
                  ></div>
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                      {selectedMetalType} Positions
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      All your {selectedMetalType.toLowerCase()} holdings
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedMetalType(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Positions List */}
            <div className="p-6 overflow-y-auto max-h-[calc(80vh-120px)]">
              {(() => {
                const metalPositions = displayPositions.filter(pos => 
                  pos.type === 'Precious Metals' && pos.subType === selectedMetalType
                );

                if (metalPositions.length === 0) {
                  return (
                    <div className="text-center py-8 text-slate-500 dark:text-slate-400">
                      No {selectedMetalType.toLowerCase()} positions found
                    </div>
                  );
                }

                const totalMetalValue = metalPositions.reduce((sum, pos) => {
                  const valueNative = pos.quantity * pos.currentPrice;
                  return sum + toPLN(valueNative, pos);
                }, 0);

                return (
                  <div className="space-y-3">
                    {/* Summary Card */}
                    <div className="bg-slate-50 dark:bg-slate-900 rounded-lg p-4 border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm text-slate-600 dark:text-slate-400">Total {selectedMetalType} Value</div>
                          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                            {totalMetalValue.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm text-slate-600 dark:text-slate-400">Positions</div>
                          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                            {metalPositions.length}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Position Cards */}
                    {metalPositions.map(pos => {
                      const valueNative = pos.quantity * pos.currentPrice;
                      const isPLN = getCurrency(pos) === 'PLN';
                      const valuePLN = toPLN(valueNative, pos);
                      const percentOfMetal = (valuePLN / totalMetalValue * 100).toFixed(1);
                      const priceInfo = displayPriceData[pos.symbol];
                      const change24h = priceInfo?.change24h || 0;
                      const gain = (pos.currentPrice - pos.avgPrice) * pos.quantity;
                      const gainPercent = ((pos.currentPrice - pos.avgPrice) / pos.avgPrice) * 100;

                      return (
                        <div 
                          key={pos.id}
                          className="bg-white dark:bg-slate-700 rounded-lg p-4 border border-slate-200 dark:border-slate-600 hover:border-slate-300 dark:hover:border-slate-500 transition-colors"
                        >
                          <div className="flex items-start justify-between mb-3">
                            <div className="flex-grow">
                              <div className="flex items-center gap-2 mb-1">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                                  {pos.symbol || pos.name}
                                </h4>
                                {pos.tags && pos.tags.length > 0 && (
                                  <div className="flex gap-1">
                                    {pos.tags.slice(0, 2).map(tag => (
                                      <span 
                                        key={tag}
                                        className="px-2 py-0.5 text-xs rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300"
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              <div className="text-sm text-slate-600 dark:text-slate-400">{pos.name}</div>
                            </div>
                            <div className="text-right">
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {valuePLN.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {percentOfMetal}% of {selectedMetalType}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-3 text-sm">
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Quantity</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {pos.quantity} oz
                              </div>
                            </div>
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Price</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {withCurrency(pos.currentPrice.toFixed(2), getCurrency(pos))}
                              </div>
                            </div>
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">Avg Price</div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {withCurrency(pos.avgPrice.toFixed(2), getCurrency(pos))}
                              </div>
                            </div>
                          </div>

                          {/* Gain/Loss */}
                          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-600 flex justify-between items-center">
                            <div>
                              <span className="text-xs text-slate-500 dark:text-slate-400">Total Gain/Loss: </span>
                              <span className={`font-semibold ${gain >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                {gain >= 0 ? '+' : ''}{withCurrency(gain.toFixed(2), getCurrency(pos))} ({gainPercent >= 0 ? '+' : ''}{gainPercent.toFixed(2)}%)
                              </span>
                            </div>
                            {change24h !== 0 && (
                              <div>
                                <span className="text-xs text-slate-500 dark:text-slate-400">24h: </span>
                                <span className={`text-sm font-medium ${change24h >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                  {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-700 flex justify-end">
              <button
                onClick={() => setSelectedMetalType(null)}
                className="px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg transition-colors font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* Global AI Analysis Modal */}
      {showAnalysis && aiAnalysis[showAnalysis] && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 z-50 backdrop-blur-sm" onClick={() => setShowAnalysis(null)}>
          <div className="bg-slate-50 dark:bg-slate-800 rounded-lg shadow-2xl max-w-5xl w-full max-h-[92vh] overflow-hidden border border-slate-200 dark:border-slate-700" onClick={(e) => e.stopPropagation()}>
            
            {/* Compact Professional Header */}
            <div className="bg-gradient-to-r from-slate-800 to-slate-900 dark:from-slate-900 dark:to-black px-6 py-4 border-b border-slate-700">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-500/20 rounded-lg flex items-center justify-center">
                    <span className="text-xl">🎯</span>
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Investment Analysis</h3>
                    <p className="text-slate-300 text-xs font-medium">
                      {(() => {
                        const pos = displayPositions.find(p => p.id === showAnalysis);
                        const item = displayWatchlist.find(i => i.id === showAnalysis);
                        const asset = pos || item;
                        return asset ? `${asset.symbol} • ${asset.name}` : '';
                      })()}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowAnalysis(null)}
                  className="text-slate-400 hover:text-white hover:bg-white/10 rounded-lg p-2 transition-colors"
                  title="Close (ESC)"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
            
            {/* Condensed Content Area */}
            <div className="overflow-y-auto max-h-[calc(92vh-140px)] bg-slate-50 dark:bg-slate-900/50">
              <div className="p-5 space-y-3">
                {(() => {
                  const analysis = aiAnalysis[showAnalysis];
                  const sections = analysis.split(/(?=\d+\.\s+\*?\*?[A-Z])/g);
                  
                  return sections.map((section, idx) => {
                    if (!section.trim()) return null;
                    
                    const titleMatch = section.match(/^(\d+\.\s+)(\*\*)?([^*\n]+)(\*\*)?/);
                    const title = titleMatch ? titleMatch[3].trim() : '';
                    const content = titleMatch ? section.replace(titleMatch[0], '').trim() : section.trim();
                    
                    // Skip sections with preamble titles (starting with * or generic intro)
                    if (title.startsWith('*') || title.toLowerCase().includes('comprehensive investment analysis')) return null;
                    
                    // Skip sections with only single character content or title
                    if (title.length === 1 || content.length === 1) return null;
                    
                    // Skip empty content sections
                    if (!content || content.length < 5) return null;
                    
                    // Icon mapping
                    let icon = '📊';
                    let iconBg = 'bg-blue-500/10';
                    let iconColor = 'text-blue-600 dark:text-blue-400';
                    
                    if (title.toLowerCase().includes('overview') || title.toLowerCase().includes('company')) {
                      icon = '🏢';
                      iconBg = 'bg-slate-500/10';
                      iconColor = 'text-slate-600 dark:text-slate-400';
                    }
                    if (title.toLowerCase().includes('valuation')) {
                      icon = '💰';
                      iconBg = 'bg-emerald-500/10';
                      iconColor = 'text-emerald-600 dark:text-emerald-400';
                    }
                    if (title.toLowerCase().includes('financial') || title.toLowerCase().includes('health')) {
                      icon = '📈';
                      iconBg = 'bg-green-500/10';
                      iconColor = 'text-green-600 dark:text-green-400';
                    }
                    if (title.toLowerCase().includes('technical')) {
                      icon = '📉';
                      iconBg = 'bg-purple-500/10';
                      iconColor = 'text-purple-600 dark:text-purple-400';
                    }
                    if (title.toLowerCase().includes('news') || title.toLowerCase().includes('development')) {
                      icon = '📰';
                      iconBg = 'bg-cyan-500/10';
                      iconColor = 'text-cyan-600 dark:text-cyan-400';
                    }
                    if (title.toLowerCase().includes('risk')) {
                      icon = '⚠️';
                      iconBg = 'bg-amber-500/10';
                      iconColor = 'text-amber-600 dark:text-amber-400';
                    }
                    if (title.toLowerCase().includes('recommendation')) {
                      icon = '🎯';
                      iconBg = 'bg-blue-500/10';
                      iconColor = 'text-blue-600 dark:text-blue-400';
                    }
                    if (title.toLowerCase().includes('position') || title.toLowerCase().includes('management')) {
                      icon = '⚙️';
                      iconBg = 'bg-indigo-500/10';
                      iconColor = 'text-indigo-600 dark:text-indigo-400';
                    }
                    
                    return (
                      <div key={idx} className="bg-slate-50 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm hover:shadow-md transition-shadow">
                        {title && (
                          <div className="bg-slate-50 dark:bg-slate-800/50 px-4 py-2.5 border-b border-slate-200 dark:border-slate-700">
                            <div className="flex items-center gap-2.5">
                              <div className={`w-7 h-7 ${iconBg} rounded flex items-center justify-center flex-shrink-0`}>
                                <span className="text-sm">{icon}</span>
                              </div>
                              <h4 className={`text-sm font-bold ${iconColor}`}>{title}</h4>
                            </div>
                          </div>
                        )}
                        <div className="px-4 py-3">
                          <div className="space-y-2 text-sm">
                            {content.split('\n').map((line, lineIdx) => {
                              const trimmed = line.trim();
                              
                              // Skip empty lines
                              if (!trimmed) return null;
                              
                              // Skip markdown section separators and headers
                              if (trimmed.match(/^#{1,6}\s*$/)) return null; // Just hashes: ###
                              if (trimmed.match(/^#{1,6}\s+.+$/)) return null; // Hashes with text: ### Section
                              if (trimmed.match(/^[-*_]{3,}$/)) return null; // Horizontal rules: ---, ***, ___
                              
                              // Bullet points
                              if (trimmed.startsWith('•') || trimmed.startsWith('-') || trimmed.startsWith('*')) {
                                const text = trimmed.substring(1).trim().replace(/^\*\*|\*\*$/g, '');
                                return (
                                  <div key={lineIdx} className="flex gap-2 items-start">
                                    <span className="text-blue-500 dark:text-blue-400 font-bold mt-0.5 flex-shrink-0">•</span>
                                    <span className="text-slate-700 dark:text-slate-300 leading-snug flex-1">{text}</span>
                                  </div>
                                );
                              }
                              
                              // Sub-headings
                              if (trimmed.startsWith('**') && trimmed.endsWith('**')) {
                                const text = trimmed.replace(/\*\*/g, '');
                                return (
                                  <h5 key={lineIdx} className="font-semibold text-slate-900 dark:text-slate-100 mt-2 mb-1 text-xs uppercase tracking-wide">
                                    {text}
                                  </h5>
                                );
                              }
                              
                              // Regular paragraphs with bold support
                              const formatted = trimmed.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-slate-900 dark:text-slate-100">$1</strong>');
                              
                              return (
                                <p key={lineIdx} className="text-slate-600 dark:text-slate-400 leading-relaxed" dangerouslySetInnerHTML={{__html: formatted}}></p>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
            
            {/* Compact Footer */}
            <div className="bg-slate-50 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 px-6 py-3 flex justify-between items-center">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 bg-purple-500/10 rounded flex items-center justify-center">
                    <svg className="w-3 h-3 text-purple-600 dark:text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                    </svg>
                  </div>
                  <span className="text-xs text-slate-600 dark:text-slate-400 font-medium">Groq AI • Llama 3.3 70B</span>
                </div>
                <div className="text-xs text-slate-400 dark:text-slate-500">
                  {new Date().toLocaleString()}
                </div>
              </div>
              <button
                onClick={() => setShowAnalysis(null)}
                className="px-4 py-1.5 bg-slate-700 hover:bg-slate-600 dark:bg-slate-600 dark:hover:bg-slate-500 text-white rounded text-sm font-medium transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* Custom Tooltip for Top Performers/Underperformers */}
      <div 
        ref={customTooltipRef}
        style={{
          position: 'fixed',
          display: 'none',
          transform: 'translate(-50%, -100%)',
          zIndex: 9999,
          pointerEvents: 'none',
          backgroundColor: 'rgba(0, 0, 0, 0.8)',
          color: 'white',
          padding: '8px 12px',
          borderRadius: '6px',
          fontSize: '12px',
          lineHeight: '1.5',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
          whiteSpace: 'nowrap',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
        }}
      />
      
      {/* News Quick View - Floating Icon */}
      <div className="fixed md:bottom-[184px] md:right-6 bottom-[80px] right-4 z-[10000]">
        {!newsPanelOpen ? (
          // Collapsed - News Icon
          <button
            onClick={() => {
              setNewsPanelOpen(true);
              if (newsData.length === 0) {
                fetchGeneralNews();
              }
            }}
            className="w-14 h-14 md:w-14 md:h-14 rounded-full bg-gradient-to-r from-blue-500 to-indigo-600 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 flex items-center justify-center text-white relative"
            title="Market News"
          >
            <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
            </svg>
            {newsData.length > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center font-bold">
                {newsData.length}
              </span>
            )}
          </button>
        ) : (
          // Expanded - News Panel - Responsive
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col md:w-[420px] md:max-h-[600px] w-[calc(100vw-32px)] max-h-[calc(100vh-120px)] fixed md:relative md:bottom-auto md:right-auto bottom-[80px] right-4">
            {/* Panel Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-700 bg-gradient-to-r from-blue-500 to-indigo-600 rounded-t-lg">
              <div className="flex items-center gap-2">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                </svg>
                <div>
                  <h3 className="text-white font-bold text-sm">Market News</h3>
                  <p className="text-blue-100 text-xs">Latest financial headlines</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => fetchGeneralNews()}
                  className="text-white hover:text-blue-200 text-xs px-2 py-1 rounded hover:bg-white/10 transition-colors"
                  title="Refresh News"
                  disabled={newsLoading}
                >
                  {newsLoading ? '⟳' : '🔄'} Refresh
                </button>
                <button
                  onClick={() => setNewsPanelOpen(false)}
                  className="text-white hover:text-blue-200 text-lg px-2 py-1 rounded hover:bg-white/10 transition-colors"
                  title="Close"
                >
                  ✕
                </button>
              </div>
            </div>
            
            {/* News Items List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {newsLoading ? (
                <div className="text-center py-8">
                  <div className="text-4xl mb-3">📰</div>
                  <p className="text-slate-600 dark:text-slate-400 text-sm">Loading news...</p>
                </div>
              ) : newsData.length === 0 ? (
                <div className="text-center py-8">
                  <div className="text-5xl mb-3">📰</div>
                  <p className="text-slate-600 dark:text-slate-400 text-sm mb-1">No news available</p>
                  <p className="text-slate-500 dark:text-slate-500 text-xs">
                    Click Refresh to load latest market news
                  </p>
                </div>
              ) : (
                newsData.map((article, index) => {
                  const timeAgo = (() => {
                    const now = new Date();
                    const articleDate = new Date(article.datetime);
                    const diffMs = now - articleDate;
                    const diffMins = Math.floor(diffMs / 60000);
                    const diffHours = Math.floor(diffMs / 3600000);
                    const diffDays = Math.floor(diffMs / 86400000);
                    
                    if (diffMins < 60) return `${diffMins}m ago`;
                    if (diffHours < 24) return `${diffHours}h ago`;
                    return `${diffDays}d ago`;
                  })();
                  
                  return (
                    <a
                      key={article.id || index}
                      href={article.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block p-3 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/50 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all hover:shadow-md"
                    >
                      <div className="flex gap-3">
                        {article.image && (
                          <div className="flex-shrink-0 w-20 h-20 rounded overflow-hidden bg-slate-200 dark:bg-slate-600">
                            <img 
                              src={article.image} 
                              alt="" 
                              className="w-full h-full object-cover"
                              onError={(e) => { e.target.style.display = 'none'; }}
                            />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <h4 className="font-semibold text-slate-800 dark:text-slate-100 text-sm line-clamp-2 mb-1">
                            {article.headline}
                          </h4>
                          {article.summary && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mb-2">
                              {article.summary}
                            </p>
                          )}
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-500">
                            <span className="font-medium">{article.source}</span>
                            <span>•</span>
                            <span>{timeAgo}</span>
                          </div>
                        </div>
                      </div>
                    </a>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
      
      {/* Calendar Quick View - Floating Icon */}
      <div className="fixed md:bottom-[104px] md:right-6 bottom-[140px] right-4 z-[10000]">
        {!calendarPanelOpen ? (
          // Collapsed - Calendar Icon
          <button
            onClick={() => setCalendarPanelOpen(true)}
            className={`w-14 h-14 md:w-14 md:h-14 rounded-full shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 flex items-center justify-center text-white relative ${
              calendarItems.some(item => {
                const itemDate = new Date(item.date);
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                itemDate.setHours(0, 0, 0, 0);
                return itemDate.getTime() === today.getTime();
              })
                ? 'bg-gradient-to-r from-orange-500 to-red-600 animate-pulse'  // Today: Orange/Red + pulse
                : 'bg-gradient-to-r from-green-500 to-teal-600'  // Normal: Green/Teal
            }`}
            title={
              calendarItems.some(item => {
                const itemDate = new Date(item.date);
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                itemDate.setHours(0, 0, 0, 0);
                return itemDate.getTime() === today.getTime();
              })
                ? 'Calendar - Events Today!'
                : 'Quick Calendar View'
            }
          >
            <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            {/* Pulsing dot for events today */}
            {calendarItems.some(item => {
              const itemDate = new Date(item.date);
              const today = new Date();
              today.setHours(0, 0, 0, 0);
              itemDate.setHours(0, 0, 0, 0);
              return itemDate.getTime() === today.getTime();
            }) && (
              <span className="absolute -top-1 -left-1 w-3 h-3 bg-yellow-400 rounded-full animate-ping"></span>
            )}
            {/* Badge showing upcoming count */}
            {calendarItems.length > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center font-bold">
                {calendarItems.filter(item => {
                  const itemDate = new Date(item.date);
                  const today = new Date();
                  today.setHours(0, 0, 0, 0);
                  return itemDate >= today;
                }).length}
              </span>
            )}
          </button>
        ) : (
          // Expanded - Calendar Panel - Responsive
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col md:w-[380px] md:max-h-[620px] w-[calc(100vw-32px)] max-h-[calc(100vh-180px)] fixed md:relative md:bottom-auto md:right-auto bottom-[140px] right-4">
            {/* Panel Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-700 bg-gradient-to-r from-green-500 to-teal-600 rounded-t-lg">
              <div className="flex items-center gap-2">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <div>
                  <h3 className="text-white font-bold text-sm">Upcoming Events</h3>
                  <p className="text-green-100 text-xs">Next 5 calendar items</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setCalendarPanelOpen(false);
                    setActiveTab('calendar');
                  }}
                  className="text-white hover:text-green-200 text-xs px-2 py-1 rounded hover:bg-white/10 transition-colors"
                  title="Open Calendar"
                >
                  📅 Full
                </button>
                <button
                  onClick={() => setCalendarPanelOpen(false)}
                  className="text-white hover:text-green-200 text-lg px-2 py-1 rounded hover:bg-white/10 transition-colors"
                  title="Close"
                >
                  ✕
                </button>
              </div>
            </div>
            
            {/* Calendar Items List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {(() => {
                // Get upcoming calendar items sorted by date
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                
                const upcomingItems = calendarItems
                  .filter(item => {
                    const itemDate = new Date(item.date);
                    itemDate.setHours(0, 0, 0, 0);
                    return itemDate >= today;
                  })
                  .sort((a, b) => new Date(a.date) - new Date(b.date))
                  .slice(0, 5); // Top 5 soonest
                
                if (upcomingItems.length === 0) {
                  return (
                    <div className="text-center py-8">
                      <div className="text-5xl mb-3">📅</div>
                      <p className="text-slate-600 dark:text-slate-400 text-sm mb-1">No upcoming events</p>
                      <p className="text-slate-500 dark:text-slate-500 text-xs">
                        Add calendar items to track important dates
                      </p>
                    </div>
                  );
                }
                
                return upcomingItems.map((item, index) => {
                  const itemDate = new Date(item.date);
                  itemDate.setHours(0, 0, 0, 0);
                  const isToday = itemDate.getTime() === today.getTime();
                  const daysUntil = Math.ceil((itemDate - today) / (1000 * 60 * 60 * 24));
                  
                  // Type emoji
                  const typeEmoji = item.type === 'Dividend' ? '💰' :
                                   item.type === 'Earning report' ? '📊' :
                                   item.type === 'Event' ? '📅' : '📝';
                  
                  return (
                    <div 
                      key={item.id}
                      className={`p-3 rounded-lg border transition-all cursor-pointer hover:shadow-md ${
                        isToday 
                          ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-300 dark:border-blue-700' 
                          : 'bg-slate-50 dark:bg-slate-700/50 border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                      onClick={() => {
                        setCalendarPanelOpen(false);
                        setActiveTab('calendar');
                      }}
                    >
                      <div className="flex items-start gap-3">
                        <div className="text-2xl flex-shrink-0">{typeEmoji}</div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <h4 className="font-semibold text-slate-800 dark:text-slate-100 text-sm truncate">
                              {item.title}
                            </h4>
                            {isToday && (
                              <span className="px-1.5 py-0.5 bg-blue-600 text-white text-xs font-medium rounded flex-shrink-0">
                                Today
                              </span>
                            )}
                            {!isToday && daysUntil <= 7 && (
                              <span className="px-1.5 py-0.5 bg-orange-500 text-white text-xs font-medium rounded flex-shrink-0">
                                {daysUntil}d
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mb-1">
                            <span>
                              {new Date(item.date).toLocaleDateString('en-US', { 
                                weekday: 'short',
                                month: 'short', 
                                day: 'numeric'
                              })}
                            </span>
                            {item.symbol && (
                              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                {item.symbol}
                              </span>
                            )}
                          </div>
                          {item.remarks && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-1">
                              {item.remarks}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}
      </div>

      {/* Dividend History Modal */}
      {dividendHistoryOpen && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 z-50 backdrop-blur-sm" 
          onClick={() => setDividendHistoryOpen(false)}
        >
          <div 
            className="bg-white dark:bg-slate-800 rounded-lg shadow-2xl md:max-w-4xl w-full md:max-h-[90vh] max-h-[95vh] overflow-hidden border border-slate-200 dark:border-slate-700" 
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-green-600 to-emerald-600 px-6 py-4 border-b border-slate-700">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/20 rounded-lg flex items-center justify-center">
                    <span className="text-xl">💰</span>
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Dividend History</h3>
                    <p className="text-green-100 text-xs font-medium">
                      {selectedDividendSymbol} • {dividendHistoryData?.positionData?.name || 'Loading...'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setDividendHistoryOpen(false)}
                  className="text-white hover:text-green-200 hover:bg-white/10 rounded-lg p-2 transition-colors"
                  title="Close"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
            
            {/* Content */}
            <div className="overflow-y-auto md:max-h-[calc(90vh-140px)] max-h-[calc(95vh-140px)] bg-slate-50 dark:bg-slate-900/50">
              {loadingDividendHistory ? (
                <div className="p-12 text-center">
                  <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mb-4"></div>
                  <p className="text-slate-600 dark:text-slate-400">Loading dividend history...</p>
                </div>
              ) : dividendHistoryData?.error ? (
                <div className="p-12 text-center">
                  <div className="text-5xl mb-4">⚠️</div>
                  <p className="text-slate-600 dark:text-slate-400 mb-2">{dividendHistoryData.error}</p>
                  <p className="text-sm text-slate-500">Try refreshing the dividends data first.</p>
                </div>
              ) : dividendHistoryData ? (
                <div className="p-6 space-y-6">
                  {/* Statistics Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="bg-white dark:bg-slate-800 rounded-lg p-4 border border-slate-200 dark:border-slate-700">
                      <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Total Records</div>
                      <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {dividendHistoryData.statistics.total}
                      </div>
                    </div>
                    
                    <div className="bg-white dark:bg-slate-800 rounded-lg p-4 border border-slate-200 dark:border-slate-700">
                      <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Annual Dividend</div>
                      <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                        {withCurrency(dividendHistoryData.statistics.annualDividend.toFixed(2), (dividendHistoryData.positionData ? getCurrency(dividendHistoryData.positionData) : 'USD'))}
                      </div>
                    </div>
                    
                    <div className="bg-white dark:bg-slate-800 rounded-lg p-4 border border-slate-200 dark:border-slate-700">
                      <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Avg Dividend</div>
                      <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {withCurrency(dividendHistoryData.statistics.avgDividend.toFixed(4), (dividendHistoryData.positionData ? getCurrency(dividendHistoryData.positionData) : 'USD'))}
                      </div>
                    </div>
                    
                    <div className="bg-white dark:bg-slate-800 rounded-lg p-4 border border-slate-200 dark:border-slate-700">
                      <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Frequency</div>
                      <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {dividendHistoryData.statistics.frequency}x/year
                      </div>
                    </div>
                  </div>
                  
                  {/* Upcoming/Forecasted Dividends */}
                  {(dividendHistoryData.futureDividends.length > 0 || dividendHistoryData.forecastedDividends.length > 0) && (
                    <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700">
                        <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                          {dividendHistoryData.futureDividends.length > 0 ? 'Upcoming Dividends' : 'Forecasted Dividends'}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {dividendHistoryData.futureDividends.length > 0 
                            ? 'Official upcoming dividend dates from API' 
                            : 'Estimated based on historical payment pattern'}
                        </p>
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-700">
                        {(dividendHistoryData.futureDividends.length > 0 
                          ? dividendHistoryData.futureDividends 
                          : dividendHistoryData.forecastedDividends
                        ).map((div, idx) => (
                          <div key={idx} className="px-4 py-3 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/50">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 bg-green-100 dark:bg-green-900/30 rounded-lg flex items-center justify-center">
                                <span className="text-lg">📅</span>
                              </div>
                              <div>
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {new Date(div.date).toLocaleDateString('en-US', { 
                                    month: 'short', 
                                    day: 'numeric', 
                                    year: 'numeric' 
                                  })}
                                  {div.estimated && (
                                    <span className="ml-2 text-xs px-2 py-0.5 bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 rounded-full">
                                      Estimated
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {(() => {
                                    const divDate = new Date(div.date);
                                    const today = new Date();
                                    const daysUntil = Math.ceil((divDate - today) / (1000 * 60 * 60 * 24));
                                    return daysUntil === 0 ? 'Today' : daysUntil === 1 ? 'Tomorrow' : `In ${daysUntil} days`;
                                  })()}
                                </div>
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-semibold text-green-600 dark:text-green-400">
                                {withCurrency(div.amount.toFixed(4), (dividendHistoryData.positionData ? getCurrency(dividendHistoryData.positionData) : 'USD'))}
                              </div>
                              {dividendHistoryData.positionData && (
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {withCurrency((div.amount * dividendHistoryData.positionData.quantity).toFixed(2), (dividendHistoryData.positionData ? getCurrency(dividendHistoryData.positionData) : 'USD'))} total
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {/* Historical Dividends */}
                  <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700">
                      <h4 className="font-semibold text-slate-900 dark:text-slate-100">Historical Dividends</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Past dividend payments
                      </p>
                    </div>
                    <div className="md:max-h-[400px] max-h-[300px] overflow-y-auto">
                      <div className="divide-y divide-slate-200 dark:divide-slate-700">
                        {dividendHistoryData.pastDividends.map((div, idx) => (
                          <div key={idx} className="px-4 py-3 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/50">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 bg-slate-100 dark:bg-slate-700 rounded-lg flex items-center justify-center">
                                <span className="text-sm text-slate-600 dark:text-slate-400">💵</span>
                              </div>
                              <div>
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {new Date(div.date).toLocaleDateString('en-US', { 
                                    month: 'short', 
                                    day: 'numeric', 
                                    year: 'numeric' 
                                  })}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {(() => {
                                    const divDate = new Date(div.date);
                                    const today = new Date();
                                    const daysAgo = Math.floor((today - divDate) / (1000 * 60 * 60 * 24));
                                    return daysAgo < 30 
                                      ? `${daysAgo} days ago` 
                                      : daysAgo < 365 
                                        ? `${Math.floor(daysAgo / 30)} months ago`
                                        : `${Math.floor(daysAgo / 365)} years ago`;
                                  })()}
                                </div>
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {withCurrency(div.amount.toFixed(4), (dividendHistoryData.positionData ? getCurrency(dividendHistoryData.positionData) : 'USD'))}
                              </div>
                              {dividendHistoryData.positionData && (
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {withCurrency((div.amount * dividendHistoryData.positionData.quantity).toFixed(2), (dividendHistoryData.positionData ? getCurrency(dividendHistoryData.positionData) : 'USD'))} total
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
            
            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex justify-between items-center">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Data powered by Alpha Vantage
              </div>
              <button
                onClick={() => setDividendHistoryOpen(false)}
                className="px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg transition-colors font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* AI Assistant - Floating Chat Bubble */}
      <div className="fixed md:bottom-6 md:right-6 bottom-4 right-4 z-[10000]">
        {!chatOpen ? (
          // Collapsed - Chat Bubble
          <button
            onClick={() => setChatOpen(true)}
            className="w-16 h-16 md:w-16 md:h-16 rounded-full bg-gradient-to-r from-blue-500 to-purple-600 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 flex items-center justify-center text-white"
            title="Open AI Assistant"
          >
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
          </button>
        ) : (
          // Expanded - Chat Window - Responsive
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col md:w-[400px] md:h-[600px] w-[calc(100vw-32px)] h-[calc(100vh-100px)] max-h-[600px] fixed md:relative md:bottom-auto md:right-auto bottom-4 right-4">
            {/* Chat Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-700 bg-gradient-to-r from-blue-500 to-purple-600 rounded-t-lg">
              <div className="flex items-center gap-2">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                <div>
                  <h3 className="text-white font-bold text-sm">AI Assistant</h3>
                  <p className="text-blue-100 text-xs">Powered by Gemini 2.5 Flash</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleClearChat}
                  className="text-white hover:text-blue-200 text-xs px-2 py-1 rounded hover:bg-white/10 transition-colors"
                  title="Clear Chat"
                >
                  🗑️
                </button>
                <button
                  onClick={() => setChatOpen(false)}
                  className="text-white hover:text-blue-200 text-lg px-2 py-1 rounded hover:bg-white/10 transition-colors"
                  title="Close Chat"
                >
                  ✕
                </button>
              </div>
            </div>
            
            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 md:max-h-[calc(600px-140px)] max-h-[calc(100vh-240px)]">
              {chatMessages.length === 0 ? (
                <div className="text-center text-slate-500 dark:text-slate-400 mt-8">
                  <div className="text-4xl mb-4">💬</div>
                  <p className="text-sm font-medium mb-2">Ask me anything about your portfolio!</p>
                  <p className="text-xs">I can analyze positions, get market data, and provide investment insights.</p>
                  <div className="mt-4 text-xs text-left space-y-2 bg-slate-50 dark:bg-slate-900 p-3 rounded">
                    <p className="font-semibold">Try asking:</p>
                    <p>• "Analyze my portfolio"</p>
                    <p>• "What's the latest on AAPL?"</p>
                    <p>• "Should I buy NVIDIA?"</p>
                    <p>• "Get news for TSLA"</p>
                  </div>
                </div>
              ) : (
                chatMessages.map((msg, idx) => (
                  <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-lg px-4 py-2 ${
                      msg.role === 'user' 
                        ? 'bg-blue-500 text-white' 
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                    }`}>
                      <div className="text-sm whitespace-pre-wrap break-words">{msg.content}</div>
                      <div className={`text-[10px] mt-1 ${
                        msg.role === 'user' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}>
                        {new Date(msg.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  </div>
                ))
              )}
              
              {chatLoading && (
                <div className="flex justify-start">
                  <div className="bg-slate-100 dark:bg-slate-700 rounded-lg px-4 py-2">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                      <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                      <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                    </div>
                  </div>
                </div>
              )}
              <div ref={chatMessagesEndRef} />
            </div>
            
            {/* Chat Input */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-700">
              <div className="flex gap-2">
                <textarea
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyPress={handleChatKeyPress}
                  placeholder="Ask about your portfolio..."
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 resize-none"
                  rows="2"
                  disabled={chatLoading}
                />
                <button
                  onClick={handleSendMessage}
                  disabled={chatLoading || !chatInput.trim()}
                  className="px-4 py-2 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-lg hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center justify-center"
                  title="Send Message"
                >
                  <span className="text-xl">📨</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-2">
                💡 Say "analyze my portfolio" or "my positions" to include your portfolio data
              </p>
            </div>
          </div>
        )}
      </div>
      
      {/* Stock News Modal */}
      {stockNewsPanelOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setStockNewsPanelOpen(false)}>
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col max-w-4xl w-full max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-700 bg-gradient-to-r from-blue-500 to-indigo-600 rounded-t-xl">
              <div className="flex items-center gap-3">
                <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                </svg>
                <div>
                  <h2 className="text-2xl font-bold text-white">Company News</h2>
                  <p className="text-blue-100 text-sm">{selectedStockSymbol} - Last 7 days</p>
                </div>
              </div>
              <button
                onClick={() => setStockNewsPanelOpen(false)}
                className="text-white hover:text-blue-200 text-2xl px-3 py-1 rounded-lg hover:bg-white/10 transition-colors"
                title="Close"
              >
                ✕
              </button>
            </div>
            
            {/* Modal Content */}
            <div className="flex-1 overflow-y-auto p-6">
              {stockNewsLoading ? (
                <div className="text-center py-12">
                  <div className="text-6xl mb-4">📰</div>
                  <p className="text-slate-600 dark:text-slate-400 text-lg">Loading news for {selectedStockSymbol}...</p>
                </div>
              ) : stockNewsData.length === 0 ? (
                <div className="text-center py-12">
                  <div className="text-6xl mb-4">📰</div>
                  <p className="text-slate-600 dark:text-slate-400 text-lg mb-2">No news found for {selectedStockSymbol}</p>
                  <p className="text-slate-500 dark:text-slate-500 text-sm">
                    No articles published in the last 7 days
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {stockNewsData.map((article, index) => {
                    const timeAgo = (() => {
                      const now = new Date();
                      const articleDate = new Date(article.datetime);
                      const diffMs = now - articleDate;
                      const diffMins = Math.floor(diffMs / 60000);
                      const diffHours = Math.floor(diffMs / 3600000);
                      const diffDays = Math.floor(diffMs / 86400000);
                      
                      if (diffMins < 60) return `${diffMins}m ago`;
                      if (diffHours < 24) return `${diffHours}h ago`;
                      return `${diffDays}d ago`;
                    })();
                    
                    return (
                      <a
                        key={article.id || index}
                        href={article.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block p-4 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/50 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all hover:shadow-lg"
                      >
                        {article.image && (
                          <div className="w-full h-48 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-600 mb-3">
                            <img 
                              src={article.image} 
                              alt="" 
                              className="w-full h-full object-cover"
                              onError={(e) => { e.target.parentElement.style.display = 'none'; }}
                            />
                          </div>
                        )}
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 text-base line-clamp-2 mb-2">
                          {article.headline}
                        </h3>
                        {article.summary && (
                          <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-3 mb-3">
                            {article.summary}
                          </p>
                        )}
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-500">
                          <span className="font-medium">{article.source}</span>
                          <span>{timeAgo}</span>
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
            
            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 rounded-b-xl">
              <div className="flex items-center justify-between">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {stockNewsData.length} {stockNewsData.length === 1 ? 'article' : 'articles'} found
                </p>
                <button
                  onClick={() => setStockNewsPanelOpen(false)}
                  className="px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      
      {/* Authentication Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl max-w-md w-full border border-slate-200 dark:border-slate-700 overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-500 dark:to-indigo-500 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-white/20 rounded-lg flex items-center justify-center">
                  <span className="text-2xl">☁️</span>
                </div>
                <div>
                  <h2 className="text-white font-bold text-lg">Cloud Sync</h2>
                  <p className="text-white/80 text-xs">Access from anywhere</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowAuthModal(false);
                  setAuthError('');
                }}
                className="text-white/80 hover:text-white transition-colors"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            {/* Content */}
            <div className="p-6">
              {/* Tab Switcher */}
              <div className="flex gap-2 mb-6 bg-slate-100 dark:bg-slate-700 p-1 rounded-lg">
                <button
                  onClick={() => setAuthMode('login')}
                  className={`flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                    authMode === 'login'
                      ? 'bg-white dark:bg-slate-600 text-slate-900 dark:text-white shadow'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Login
                </button>
                <button
                  onClick={() => setAuthMode('signup')}
                  className={`flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                    authMode === 'signup'
                      ? 'bg-white dark:bg-slate-600 text-slate-900 dark:text-white shadow'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Sign Up
                </button>
              </div>
              
              {/* Form */}
              <form onSubmit={handleAuth} className="space-y-4">
                {authError && (
                  <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg text-sm">
                    {authError}
                  </div>
                )}
                
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Email
                  </label>
                  <input
                    type="email"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="your@email.com"
                    required
                    className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:focus:ring-blue-400 focus:border-transparent text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Password
                  </label>
                  <input
                    type="password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    minLength={6}
                    className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:focus:ring-blue-400 focus:border-transparent text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500"
                  />
                  {authMode === 'signup' && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Minimum 6 characters
                    </p>
                  )}
                </div>
                
                <button
                  type="submit"
                  className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-medium py-3 rounded-lg transition-all shadow-lg hover:shadow-xl"
                >
                  {authMode === 'login' ? 'Login' : 'Create Account'}
                </button>
              </form>
              
              {/* Info */}
              <div className="mt-6 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                <div className="flex gap-3">
                  <span className="text-2xl">ℹ️</span>
                  <div className="text-xs text-blue-700 dark:text-blue-300">
                    <p className="font-medium mb-1">Free cloud storage powered by Supabase</p>
                    <ul className="space-y-1 opacity-80">
                      <li>✓ Access from any device</li>
                      <li>✓ Automatic backup</li>
                      <li>✓ Secure & encrypted</li>
                      <li>✓ 500MB storage free forever</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<PortfolioManager />);
  
