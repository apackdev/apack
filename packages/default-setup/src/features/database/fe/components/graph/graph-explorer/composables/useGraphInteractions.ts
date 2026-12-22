import type { Ref, ShallowRef } from 'vue';
import type { EdgeData, Graph, IElementEvent } from '@antv/g6';

/** The node its panel describes: what the query answered with for it, and how many edges it has */
export interface SelectedNode {
  id: string;
  type?: string;
  label?: string;
  connections?: number;
  [key: string]: unknown;
}

export function useGraphInteractions(
  graphInstance: ShallowRef<Graph | null>,
  selectedNode: Ref<SelectedNode | null>,
  zoomLevel: Ref<number>,
  isDragging: Ref<boolean>
) {
  function handleNodeClick(event: IElementEvent) {
    if (!graphInstance.value) return;
    
    const { target } = event;
    const nodeId = target.id;
    const nodeData = graphInstance.value.getNodeData(nodeId);
    
    if (nodeData) {
      // Count connections
      const edges = graphInstance.value.getEdgeData();
      const connections = edges.filter((edge: EdgeData) => 
        edge.source === nodeId || edge.target === nodeId
      ).length;
      
      selectedNode.value = {
        id: nodeId,
        type: nodeData.data?.type as string | undefined,
        label: nodeData.data?.label as string | undefined,
        connections,
        ...nodeData.data
      };
    }
  }
  
  function handleCanvasClick() {
    selectedNode.value = null;
  }
  
  function handleZoomChange(zoom: number) {
    zoomLevel.value = zoom;
  }
  
  function handleDragStart() {
    isDragging.value = true;
    document.body.style.cursor = 'grabbing';
  }
  
  function handleDragEnd() {
    isDragging.value = false;
    document.body.style.cursor = '';
  }
  
  return {
    handleNodeClick,
    handleCanvasClick,
    handleZoomChange,
    handleDragStart,
    handleDragEnd,
  };
} 