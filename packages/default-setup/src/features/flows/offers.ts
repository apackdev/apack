// What Flows offers outside its own page: what needs the person, and what the search across everything finds.
import type { AttentionItem, SearchArgs, SearchHit } from '@apackdev/sdk/define';
import { searchHits } from '#features/scripts/model/search.ts';
import { findFlow, findFlows } from './find.ts';
import { attentionItem, type Notice } from './model/notices.ts';

/** What flows told the person, but for the failures of one that was turned off or deleted since */
export const attention = ({ data }: { data: { notices: readonly Notice[] } }): AttentionItem[] =>
  data.notices.filter(({ failed }) => !failed || findFlow(failed.flow)?.enabled).map(attentionItem);

export const search = (args: SearchArgs): SearchHit[] => searchHits(findFlows(), args, 'Flow');
