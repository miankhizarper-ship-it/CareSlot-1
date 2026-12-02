export const blankFilters = { specialty: '', city: '', maxFee: '', q: '', date: '' };
export function activeFilters(query, specialties) {
  const labels = { q: 'Search', specialty: 'Specialty', city: 'City', maxFee: 'Max fee', date: 'Date' };
  return Object.entries(query).filter(([,value]) => value !== '').map(([key,value]) => ({
    key, label: labels[key], value: key === 'specialty' ? specialties.find(item => item.id === value)?.name || value : key === 'maxFee' ? `PKR ${Number(value).toLocaleString('en-PK')}` : value,
  }));
}
