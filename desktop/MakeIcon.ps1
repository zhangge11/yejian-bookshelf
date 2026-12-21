param([Parameter(Mandatory=$true)][string]$Target)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
function New-SolidColor([string]$Hex) {
    return [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($Hex))
}
function New-PageShape([int]$Offset) {
    $p=[Drawing.Drawing2D.GraphicsPath]::new()
    $p.AddBezier(38,94,72,92,99,99,121,119)
    $p.AddLine(121,119,121,211)
    $p.AddBezier(121,211,95,191,70,187,38,187)
    $p.CloseFigure()
    if($Offset -eq 1) {
        $mirror=[Drawing.Drawing2D.Matrix]::new(-1,0,0,1,256,0)
        $p.Transform($mirror)
        $mirror.Dispose()
    }
    return $p
}
function Get-IconPixels([int]$Size){
    $bitmap=[Drawing.Bitmap]::new($Size,$Size,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics=[Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.ScaleTransform(($Size/256),($Size/256))
    $shape=[Drawing.Drawing2D.GraphicsPath]::new()
    $shape.AddArc(4,4,112,112,180,90)
    $shape.AddArc(140,4,112,112,270,90)
    $shape.AddArc(140,140,112,112,0,90)
    $shape.AddArc(4,140,112,112,90,90)
    $shape.CloseFigure()
    $gradient=[Drawing.Drawing2D.LinearGradientBrush]::new([Drawing.Rectangle]::new(0,0,256,256),[Drawing.ColorTranslator]::FromHtml('#337862'),[Drawing.ColorTranslator]::FromHtml('#143e36'),[single]65)
    $gold=New-SolidColor '#ffca70'
    $cream=New-SolidColor '#fff9e8'
    $leaf=New-SolidColor '#c0dfb2'
    $left=New-PageShape 0
    $right=New-PageShape 1
    $graphics.FillPath($gradient,$shape)
    $graphics.FillPath($cream,$left)
    $graphics.FillPath($cream,$right)
    $sprout=[Drawing.Drawing2D.GraphicsPath]::new()
    $sprout.AddBezier(68,56,95,56,115,67,121,97)
    $sprout.AddBezier(121,97,92,94,75,81,68,56)
    $graphics.FillPath($leaf,$sprout)
    $sun=[Drawing.Drawing2D.GraphicsPath]::new()
    $sun.AddBezier(135,92,135,63,152,41,190,39)
    $sun.AddBezier(190,39,185,69,165,87,135,92)
    $graphics.FillPath($gold,$sun)
    $bookmark=[Drawing.Point[]]@([Drawing.Point]::new(174,99),[Drawing.Point]::new(196,95),[Drawing.Point]::new(196,154),[Drawing.Point]::new(185,145),[Drawing.Point]::new(174,157))
    $graphics.FillPolygon($gold,$bookmark)
    $stream=[IO.MemoryStream]::new()
    $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
    $bytes=$stream.ToArray()
    foreach($item in @($stream,$sprout,$sun,$right,$left,$shape,$gradient,$cream,$gold,$leaf,$graphics,$bitmap)){$item.Dispose()}
    return ,$bytes
}
$sizes=@(16,20,24,32,40,48,64,128,256)
$writer=[IO.BinaryWriter]::new([IO.File]::Create($Target))
try{
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$sizes.Count)
    $data=@{}
    $offset=6+$sizes.Count*16
    foreach($sz in $sizes){
        $data[$sz]=Get-IconPixels $sz
        $writer.Write([byte]($sz%256));$writer.Write([byte]($sz%256))
        $writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]32)
        $writer.Write([int]$data[$sz].Length);$writer.Write([int]$offset)
        $offset+=$data[$sz].Length
    }
    foreach($sz in $sizes){$writer.Write([byte[]]$data[$sz])}
}finally{$writer.Dispose()}
