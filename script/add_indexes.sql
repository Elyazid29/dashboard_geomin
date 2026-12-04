SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Fact_Assay_Nikel_BHID_Sample' AND object_id = OBJECT_ID('dbo.Fact_Assay_Nikel'))
    CREATE UNIQUE INDEX UX_Fact_Assay_Nikel_BHID_Sample ON dbo.Fact_Assay_Nikel(BHID, SAMPLE_ID) WHERE SAMPLE_ID IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Fact_Assay_Nikel_BHID' AND object_id = OBJECT_ID('dbo.Fact_Assay_Nikel'))
    CREATE INDEX IX_Fact_Assay_Nikel_BHID ON dbo.Fact_Assay_Nikel(BHID);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Fact_Assay_Nikel_DateStart' AND object_id = OBJECT_ID('dbo.Fact_Assay_Nikel'))
    CREATE INDEX IX_Fact_Assay_Nikel_DateStart ON dbo.Fact_Assay_Nikel(DateStart);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Fact_QAQC_Nikel_Sample_Qc' AND object_id = OBJECT_ID('dbo.Fact_QAQC_Nikel'))
    CREATE UNIQUE INDEX UX_Fact_QAQC_Nikel_Sample_Qc ON dbo.Fact_QAQC_Nikel(SAMPLE_ID, QC_TYPE) WHERE SAMPLE_ID IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Dim_Header_Nikel_BHID' AND object_id = OBJECT_ID('dbo.Dim_Header_Nikel'))
    CREATE UNIQUE INDEX UX_Dim_Header_Nikel_BHID ON dbo.Dim_Header_Nikel(BHID);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Dim_Header_Nikel_Flag_Tahun' AND object_id = OBJECT_ID('dbo.Dim_Header_Nikel'))
    CREATE INDEX IX_Dim_Header_Nikel_Flag_Tahun ON dbo.Dim_Header_Nikel(Flag_RKAB, Tahun);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Dim_Header_Nikel_Tanggal' AND object_id = OBJECT_ID('dbo.Dim_Header_Nikel'))
    CREATE INDEX IX_Dim_Header_Nikel_Tanggal ON dbo.Dim_Header_Nikel(TanggalMulai);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Dim_Header_Bauksit_BHID' AND object_id = OBJECT_ID('dbo.Dim_Header_Bauksit'))
    CREATE UNIQUE INDEX UX_Dim_Header_Bauksit_BHID ON dbo.Dim_Header_Bauksit(BHID);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Fact_Assay_Bauksit_BHID' AND object_id = OBJECT_ID('dbo.Fact_Assay_Bauksit'))
    CREATE INDEX IX_Fact_Assay_Bauksit_BHID ON dbo.Fact_Assay_Bauksit(BHID);
GO
SELECT i.name, o.name AS table_name, i.is_unique
FROM sys.indexes i JOIN sys.objects o ON o.object_id = i.object_id
WHERE i.name LIKE 'UX_%' OR i.name LIKE 'IX_%'
ORDER BY o.name, i.name;
GO
