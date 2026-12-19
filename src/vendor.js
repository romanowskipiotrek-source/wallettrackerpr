// Libraries the app uses, bundled at build time with pinned versions
// (previously loaded from CDNs on every page view).
// They are exposed as globals so src/app.jsx works exactly as before.
import React from 'react';
import * as ReactDOM from 'react-dom/client';
import Chart from 'chart.js/auto';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { createClient } from '@supabase/supabase-js';

window.React = React;
window.ReactDOM = ReactDOM;
window.Chart = Chart;
window.ChartDataLabels = ChartDataLabels;
window.supabase = { createClient };
