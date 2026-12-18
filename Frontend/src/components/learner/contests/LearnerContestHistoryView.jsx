import { useState, useEffect, useCallback } from 'react';
import { Trophy, Loader2, AlertCircle, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import { API_BASE } from '../../../config/api';
import './LearnerContestHistoryView.css';

const PAGE_SIZE = 15;

function formatTimeTaken(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;

  if (hrs > 0) {
    return `${hrs} hr ${mins} min ${remSec} sec`;
  }
  if (mins > 0) {
    return `${mins} min ${remSec} sec`;
  }
  return `${remSec} sec`;
}

export function LearnerContestHistoryView() {
  const [history, setHistory] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    currentPage: 1,
    pageSize: PAGE_SIZE,
    totalRecords: 0,
    totalPages: 1
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchHistory = useCallback(async (targetPage = 1) => {
    setLoading(true);
    setError('');
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(
        `${API_BASE}/learners/contest-history?page=${targetPage}&limit=${PAGE_SIZE}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: 'include'
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load contest history.');
      }
      setHistory(Array.isArray(data.history) ? data.history : []);
      if (data.pagination) {
        setPagination(data.pagination);
      }
    } catch (err) {
      setError(err.message || 'Failed to load contest history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setError('');
      try {
        const token = sessionStorage.getItem('upskillr_token');
        const res = await fetch(
          `${API_BASE}/learners/contest-history?page=${page}&limit=${PAGE_SIZE}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            credentials: 'include'
          }
        );
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to load contest history.');
        }
        setHistory(Array.isArray(data.history) ? data.history : []);
        if (data.pagination) {
          setPagination(data.pagination);
        }
      } catch (err) {
        if (active) setError(err.message || 'Failed to load contest history.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [page]);

  return (
    <section className="contest-history-page" aria-label="My Contest History">
      <header className="contest-history-header">
        <span className="contest-history-eyebrow">
          <Trophy size={13} />
          <span>WEEKLY CONTESTS</span>
        </span>
        <h1 className="contest-history-title">My Contest History</h1>
        <p className="contest-history-subtitle">
          Your finalized results from completed Weekly Contests.
        </p>
      </header>

      {error && (
        <div className="contest-history-error-box" role="alert">
          <div className="contest-history-error-text">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="contest-history-retry-btn"
            onClick={() => fetchHistory(page)}
          >
            <RefreshCw size={14} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading ? (
        <div className="contest-history-loading" role="status">
          <Loader2 size={18} className="contest-history-spin" />
          <span>Loading contest history...</span>
        </div>
      ) : !error && history.length === 0 ? (
        <div className="contest-history-empty">
          <div className="contest-history-empty-icon" aria-hidden="true">
            <Trophy size={28} />
          </div>
          <p className="contest-history-empty-text">
            No contest history yet. Participate in a Weekly Challenge to see your results here!
          </p>
        </div>
      ) : history.length > 0 ? (
        <>
          <div className="contest-history-table-card">
            <table className="contest-history-table">
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Contest / Quiz Name</th>
                  <th scope="col">Marks</th>
                  <th scope="col">Time Taken</th>
                </tr>
              </thead>
              <tbody>
                {history.map((row) => (
                  <tr key={String(row.contestId)}>
                    <td className="contest-history-rank-cell" data-label="Rank">#{row.rank}</td>
                    <td className="contest-history-name-cell" data-label="Contest / Quiz">{row.contestName}</td>
                    <td className="contest-history-marks-cell" data-label="Marks">
                      {row.marks}/{row.totalMarks}
                    </td>
                    <td className="contest-history-time-cell" data-label="Time Taken">
                      {formatTimeTaken(row.timeTakenSeconds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 && (
            <nav className="contest-history-pagination" aria-label="Contest history pagination">
              <button
                type="button"
                className="contest-history-page-btn"
                disabled={pagination.currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={16} />
                <span>Previous</span>
              </button>
              <span className="contest-history-page-info">
                Page {pagination.currentPage} of {pagination.totalPages}
              </span>
              <button
                type="button"
                className="contest-history-page-btn"
                disabled={pagination.currentPage >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              >
                <span>Next</span>
                <ChevronRight size={16} />
              </button>
            </nav>
          )}
        </>
      ) : null}
    </section>
  );
}
