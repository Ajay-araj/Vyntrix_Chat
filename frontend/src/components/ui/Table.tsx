import type { ReactNode } from 'react'

export function DataTable({
  headers,
  children,
  className = '',
}: {
  headers: ReactNode[]
  children: ReactNode
  className?: string
}) {
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-[#202020] bg-[#050505]/70 font-mono-num text-[11px] font-medium uppercase tracking-[0.14em] text-[#898989]">
            {headers.map((header, idx) => (
              <th key={idx} className="whitespace-nowrap px-4 py-3 first:pl-5 last:pr-5">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#202020]/70">{children}</tbody>
      </table>
    </div>
  )
}
